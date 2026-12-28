// Imports
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  closeDatabase, getDatabase, initDatabase, resolveDatabasePath,
  serializeDatabase, validateDatabaseBuffer, vaultPathFor
} from '../db/database.js';
import { hostnameFromHostHeader, isLoopbackHostname, NATIVE_ORIGINS } from '../middleware/localAccessGuard.js';
import { decryptAnyBackupBuffer } from '../utils/backupCrypto.js';
import { readBackupKey } from '../utils/backupKey.js';
import { createHttpError } from '../utils/validation.js';
import { createConsistentBackupBuffer, encryptCurrentBackup } from './backupService.js';
import { logAudit } from './auditService.js';
import { isVaultEnabled, resetVaultStateForDatabaseDeletion } from './vaultService.js';
import { env } from '../config/env.js';

// --- Helpers ---
function isLoopbackRemoteAddress(address) {
  const value = String(address || '').trim().toLowerCase().replace(/^::ffff:/, '');
  return value === '::1' || value === '127.0.0.1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(value);
}

// Gateway da bridge Docker/WSL2: dentro do contentor, um pedido vindo do
// browser do host (porta publicada só em 127.0.0.1) chega com este IP
// privado, nunca com loopback. Só conta em modo container-local-only.
function isPrivateRemoteAddress(address) {
  const value = String(address || '').trim().toLowerCase().replace(/^::ffff:/, '');
  const match = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(value);
  if (!match) return false;
  const [a, b] = [Number(match[1]), Number(match[2])];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function localOnlyError() {
  const error = createHttpError(403, 'Apagar a base de dados só é permitido no browser deste computador (localhost), não por telemóvel ou acesso remoto.');
  error.code = 'DELETE_LOCAL_ONLY';
  return error;
}

export function assertDesktopLocalRequest(req, { containerLocalOnly = env.containerLocalOnly() } = {}) {
  const forwarded = ['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'forwarded']
    .some((header) => req.headers?.[header]);
  const origin = req.headers?.origin;
  let originLocal = true;
  if (origin) {
    if (NATIVE_ORIGINS.has(origin)) originLocal = false;
    else {
      try { originLocal = isLoopbackHostname(new URL(origin).hostname); }
      catch { originLocal = false; }
    }
  }
  // Host/Origin são cabeçalhos forjáveis por uma sessão remota (ex.: via
  // Tailscale com Host: localhost): exigir também socket loopback real.
  // Exceção Docker: com CONTAINER_LOCAL_ONLY=1 a porta só está publicada
  // em loopback do host (compose), mas o socket é o gateway privado da
  // bridge — aceitar esse caso apenas sem forwarded (Tailscale Serve
  // injeta-os) e com Host/Origin loopback. Sessão + PIN fresco continuam
  // obrigatórios na rota, antes deste check.
  const remoteAddress = req.socket?.remoteAddress || req.connection?.remoteAddress;
  const socketLocal = isLoopbackRemoteAddress(remoteAddress)
    || (containerLocalOnly && isPrivateRemoteAddress(remoteAddress));
  if (!socketLocal || forwarded || !originLocal
    || !isLoopbackHostname(hostnameFromHostHeader(req.headers?.host))) {
    throw localOnlyError();
  }
}

function unlinkIfExists(file) {
  try { fs.unlinkSync(file); return true; } catch { return false; }
}

function writeVerifiedPreDeleteBackup({ passphrase, deleteKeys }) {
  const plain = createConsistentBackupBuffer();
  const before = validateDatabaseBuffer(plain);
  const encrypted = encryptCurrentBackup(plain, passphrase);
  const dir = path.join(path.dirname(resolveDatabasePath()), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  try { fs.chmodSync(dir, 0o700); } catch { /* Windows */ }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `pre-delete-${stamp}.sqlite.enc`;
  const target = path.join(dir, filename);
  const fd = fs.openSync(target, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, encrypted);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  try { fs.chmodSync(target, 0o600); } catch { /* Windows */ }
  const written = fs.readFileSync(target);
  const key = deleteKeys ? null : readBackupKey(resolveDatabasePath());
  const decrypted = decryptAnyBackupBuffer(written, { key, passphrase });
  const verified = validateDatabaseBuffer(decrypted);
  if (verified.accounts !== before.accounts || verified.transactions !== before.transactions) {
    throw createHttpError(500, 'O backup pré-eliminação não verificou. Nada foi apagado.');
  }
  return { filename, target, counts: before };
}

// --- Public API ---
export function deleteDatabase(body = {}, auth = null) {
  const confirm = String(body.confirm || '').trim().toUpperCase();
  if (!['APAGAR', 'DELETE'].includes(confirm)) {
    throw createHttpError(400, 'Confirmação em falta: escreve APAGAR para continuar.');
  }
  const scope = {
    delete_backups: body.delete_backups === true,
    delete_keys: body.delete_keys === true,
    delete_sessions: body.delete_sessions === true
  };
  const passphrase = String(body.passphrase || '');
  if (passphrase && passphrase.length < 8) {
    throw createHttpError(400, 'A passphrase do backup deve ter pelo menos 8 caracteres.');
  }
  if (scope.delete_keys && passphrase.length < 8) {
    throw createHttpError(400, 'Para apagar as chaves, define uma passphrase de backup (mín. 8 caracteres); sem ela o backup pré-eliminação ficaria irrecuperável.');
  }
  if (isVaultEnabled() && !getDatabase()) throw createHttpError(423, 'Desbloqueia o Cofre antes de apagar.');

  // Backup encriptado verificado primeiro: qualquer falha aqui aborta
  // antes de tocar na base de dados.
  const backup = writeVerifiedPreDeleteBackup({ passphrase, deleteKeys: scope.delete_keys });
  const dbPath = resolveDatabasePath();
  const dataDir = path.dirname(dbPath);
  const suffix = `.delete-tmp-${crypto.randomUUID()}`;
  // Rollback/staging de restauro são cópias em claro da BD: apagam-se sempre.
  const stagingLeftovers = (fs.existsSync(dataDir) ? fs.readdirSync(dataDir) : [])
    .filter((name) => name.startsWith(`${path.basename(dbPath)}.restore-tmp-`)
      || name.startsWith(`${path.basename(vaultPathFor(dbPath))}.tmp-`)
      || name.startsWith(`${path.basename(vaultPathFor(dbPath))}.corrupt-`)
      || name.startsWith(`${path.basename(dbPath)}.pre-v`)
      || name.includes('.delete-tmp-'))
    .map((name) => path.join(dataDir, name));
  const candidates = [
    dbPath, `${dbPath}-wal`, `${dbPath}-shm`,
    vaultPathFor(dbPath), `${vaultPathFor(dbPath)}.prev`, `${dbPath}.pre-vault.bak`,
    `${dbPath}.pre-restore-rollback`, ...stagingLeftovers
  ];
  const moved = [];
  closeDatabase();
  resetVaultStateForDatabaseDeletion();
  try {
    for (const file of candidates) {
      if (!fs.existsSync(file)) continue;
      const staged = `${file}${suffix}`;
      fs.renameSync(file, staged);
      moved.push([file, staged]);
    }
    const db = initDatabase();
    const seed = {
      accounts: db.prepare('SELECT COUNT(*) AS n FROM accounts').get().n,
      transactions: db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n
    };
    if (!seed.accounts || seed.transactions !== 0) {
      throw new Error('Seed limpo inválido após eliminação.');
    }
  } catch (error) {
    try { closeDatabase(); } catch { /* já fechada */ }
    for (const file of candidates) unlinkIfExists(file);
    for (const [file, staged] of moved) {
      try { fs.renameSync(staged, file); } catch { /* reportar erro original */ }
    }
    throw createHttpError(500, `Não foi possível concluir a eliminação; os ficheiros anteriores foram repostos. Backup: ${backup.filename}.`);
  }
  for (const [, staged] of moved) unlinkIfExists(staged);

  const warnings = [];
  try { auth?.apiTokens?.revokeAll?.(); } catch { warnings.push('api_tokens'); }
  unlinkIfExists(path.join(dataDir, 'api-tokens.json'));
  let deletedBackups = 0;
  if (scope.delete_backups) {
    const dir = path.join(dataDir, 'backups');
    for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      if (name === backup.filename) continue;
      if (unlinkIfExists(path.join(dir, name))) deletedBackups += 1;
      else warnings.push('backups');
    }
  }
  if (scope.delete_keys) {
    unlinkIfExists(path.join(dataDir, 'backup.key'));
    // Chaves preservadas de Kits anteriores também desencriptam backups.
    for (const name of fs.existsSync(dataDir) ? fs.readdirSync(dataDir) : []) {
      if (name.startsWith('backup.key.previous-')) unlinkIfExists(path.join(dataDir, name));
    }
    unlinkIfExists(path.join(dataDir, 'auth-settings.json'));
    try { auth?.rotateInstanceSecret?.(); } catch { warnings.push('instance_secret'); }
  }
  if (scope.delete_sessions) {
    try { auth?.clearAllSessions?.(); } catch { warnings.push('sessions'); }
    unlinkIfExists(path.join(dataDir, 'auth-sessions.json'));
  }

  const record = {
    at: new Date().toISOString(), action: 'DATABASE_DELETE', scope,
    pre_delete_backup: backup.filename, deleted_backups: deletedBackups,
    previous_counts: backup.counts
  };
  try {
    const logPath = path.join(dataDir, 'database-deletions.log');
    fs.appendFileSync(logPath, `${JSON.stringify(record)}\n`, { mode: 0o600 });
    try { fs.chmodSync(logPath, 0o600); } catch { /* Windows */ }
  } catch { warnings.push('deletion_log'); }
  try { logAudit('DATABASE_DELETE', 'database', null, record); } catch { /* seed já válido */ }

  return {
    deleted: true,
    scope,
    pre_delete_backup: backup.filename,
    backup_verified: true,
    deleted_backups: deletedBackups,
    sessions_revoked: scope.delete_sessions,
    warnings: [...new Set(warnings)]
  };
}
