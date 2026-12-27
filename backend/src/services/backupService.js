// Imports
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { getDatabase, serializeDatabase, validateDatabaseBuffer } from '../db/database.js';

// Helper Methods
function buildTempBackupPath() {
  const uniqueName = `financas-tmp-${crypto.randomUUID()}.sqlite`;
  return path.join(os.tmpdir(), uniqueName);
}

function buildDownloadFilename() {
  const today = new Date().toISOString().slice(0, 10);
  return `financas-backup-${today}.sqlite`;
}

// Main Logic
// Buffer consistente sem escrever a BD em claro em disco (importante em
// modo Cofre, onde a BD só existe em memória e no .vault encriptado).
export function createConsistentBackupBuffer() {
  return serializeDatabase();
}

export async function createConsistentBackupFile() {
  const tempPath = buildTempBackupPath();
  const downloadFilename = buildDownloadFilename();
  await fs.writeFile(tempPath, createConsistentBackupBuffer(), { mode: 0o600 });
  try { fsSync.chmodSync(tempPath, 0o600); } catch { /* Windows */ }
  return { tempPath, downloadFilename };
}

export async function removeTempFile(filePath) {
  if (!filePath) return;
  try {
    await fs.unlink(filePath);
  } catch {
    // Ignorar se o ficheiro temporário já tiver sido removido
  }
}
// --- Fase 5: backup automático agendável + restauro ---
import fsSync from 'node:fs';
import { closeDatabase, initDatabase, isDatabaseWriteGateClosed, resolveDatabasePath, setDatabaseWriteGate } from '../db/database.js';
import { decryptAnyBackupBuffer, encryptBackupBufferV2, isEncryptedBackup } from '../utils/backupCrypto.js';
import { ensureBackupKey, exportRecoveryKit, importRecoveryKit, listPreservedBackupKeys, readBackupKey } from '../utils/backupKey.js';
import { createHttpError } from '../utils/validation.js';
import { logAudit } from './auditService.js';
import { flushVault, isVaultEnabled, replaceVaultDatabase } from './vaultService.js';
import { env } from '../config/env.js';

function getSetting(key, fallback = null) {
  const row = getDatabase().prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

function setSetting(key, value) {
  getDatabase().prepare(
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, String(value));
}

// Escrita atómica: tmp na mesma pasta, fsync, rename, fsync da pasta.
async function writeFileAtomic(target, buffer) {
  const staging = `${target}.tmp-${crypto.randomUUID()}`;
  const handle = await fs.open(staging, 'w', 0o600);
  try {
    await handle.writeFile(buffer);
    await handle.sync();
  } finally {
    await handle.close();
  }
  try { fsSync.chmodSync(staging, 0o600); } catch { /* Windows */ }
  await fs.rename(staging, target);
  try { fsSync.chmodSync(target, 0o600); } catch { /* Windows */ }
  try {
    const dirHandle = await fs.open(path.dirname(target), 'r');
    try { await dirHandle.sync(); } finally { await dirHandle.close(); }
  } catch { /* Windows não permite fsync de diretório */ }
}

function hasBackupKey() {
  try { return Boolean(readBackupKey(resolveDatabasePath())); } catch { return false; }
}

export function encryptCurrentBackup(plain, passphrase = '') {
  const key = ensureBackupKey(resolveDatabasePath());
  return encryptBackupBufferV2(plain, {
    key,
    passphrase: passphrase || env.backupPassphrase()
  });
}

export function getRecoveryKit() {
  return exportRecoveryKit(resolveDatabasePath());
}

export function setRecoveryKit(kit) {
  const result = importRecoveryKit(resolveDatabasePath(), kit);
  logAudit('RECOVERY_KIT_IMPORT', 'backup', null, {});
  return result;
}

export function getAutoBackupSettings() {
  return {
    enabled: getSetting('auto_backup_enabled', '0') === '1',
    interval_hours: Number(getSetting('auto_backup_interval_hours', '24')),
    last_run_at: getSetting('auto_backup_last_run_at'),
    last_error: getSetting('auto_backup_last_error'),
    last_verified_at: getSetting('auto_backup_last_verified_at'),
    encrypted: true,
    encryption: 'v2',
    key_present: hasBackupKey(),
    note: 'Backups encriptados por omissão (AES-256-GCM) com a chave local backup.key, guardada fora da pasta backups. Exporta o Kit de Recuperação e guarda-o fora do computador: sem a chave (ou passphrase, se definida), o backup não é recuperável. Não copies a pasta de dados inteira para a cloud sem encriptação — a chave iria junto.'
  };
}

export function updateAutoBackupSettings({ enabled, interval_hours }) {
  if (enabled !== undefined) setSetting('auto_backup_enabled', enabled ? '1' : '0');
  if (interval_hours !== undefined) {
    const hours = Number(interval_hours);
    if (!Number.isFinite(hours) || hours < 1 || hours > 24 * 30) {
      throw createHttpError(400, 'interval_hours deve estar entre 1 e 720.');
    }
    setSetting('auto_backup_interval_hours', hours);
  }
  logAudit('AUTO_BACKUP_SETTINGS', 'backup', null, getAutoBackupSettings());
  return getAutoBackupSettings();
}

function backupsDirectory() {
  const dir = path.join(path.dirname(resolveDatabasePath()), 'backups');
  fsSync.mkdirSync(dir, { recursive: true });
  try { fsSync.chmodSync(dir, 0o700); } catch { /* Windows */ }
  for (const name of fsSync.readdirSync(dir)) {
    try { fsSync.chmodSync(path.join(dir, name), 0o600); } catch { /* Windows */ }
  }
  return dir;
}

export async function runAutoBackup({ force = false } = {}) {
  const settings = getAutoBackupSettings();
  if (!settings.enabled && !force) return { skipped: true, reason: 'disabled' };
  if (!force && settings.last_run_at) {
    const elapsedHours = (Date.now() - new Date(settings.last_run_at).getTime()) / 3600000;
    if (elapsedHours < settings.interval_hours) return { skipped: true, reason: 'not_due' };
  }

  try {
    const plain = createConsistentBackupBuffer();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `financas-auto-${stamp}.sqlite.enc`;
    const target = path.join(backupsDirectory(), filename);
    const encrypted = encryptCurrentBackup(plain);
    await writeFileAtomic(target, encrypted);
    const written = await fs.readFile(target);
    const key = readBackupKey(resolveDatabasePath());
    validateDatabaseBuffer(decryptAnyBackupBuffer(written, { key, passphrase: env.backupPassphrase() }));
    setSetting('auto_backup_last_verified_at', new Date().toISOString());
    setSetting('auto_backup_last_error', '');

    // Manter os 10 backups automáticos mais recentes
    const files = fsSync.readdirSync(backupsDirectory())
      .filter((f) => f.startsWith('financas-auto-')).sort();
    for (const old of files.slice(0, Math.max(0, files.length - 10))) {
      fsSync.unlinkSync(path.join(backupsDirectory(), old));
    }
    const preRestoreFiles = fsSync.readdirSync(backupsDirectory())
      .filter((f) => f.startsWith('pre-restore-')).sort();
    for (const old of preRestoreFiles.slice(0, Math.max(0, preRestoreFiles.length - 10))) {
      fsSync.unlinkSync(path.join(backupsDirectory(), old));
    }

    setSetting('auto_backup_last_run_at', new Date().toISOString());
    logAudit('AUTO_BACKUP', 'backup', null, { filename, encrypted: true });
    flushVault();
    return { skipped: false, filename, encrypted: true };
  } catch (error) {
    try { setSetting('auto_backup_last_error', String(error.message || error).slice(0, 500)); } catch { /* BD indisponível */ }
    throw error;
  }
}

export function startAutoBackupScheduler() {
  const tick = () => { runAutoBackup().catch((error) => console.error('[Backup automático]:', error.message)); };
  tick();
  const timer = setInterval(tick, 30 * 60 * 1000);
  timer.unref?.();
  return timer;
}

async function restoreBackupInner(buffer, passphrase = '') {
  let plain = buffer;
  if (isEncryptedBackup(buffer)) {
    let key = null;
    try { key = readBackupKey(resolveDatabasePath()); } catch { key = null; }
    // Chave atual primeiro; depois as preservadas de Kits anteriores,
    // para backups antigos continuarem restauráveis após trocar a chave.
    const candidateKeys = [key, ...listPreservedBackupKeys(resolveDatabasePath())].filter(Boolean);
    let decrypted = null;
    for (const candidate of [...candidateKeys, null]) {
      try {
        decrypted = decryptAnyBackupBuffer(buffer, { key: candidate, passphrase });
        break;
      } catch { /* tentar a próxima chave */ }
    }
    if (!decrypted) {
      throw createHttpError(400, 'Não foi possível desencriptar: passphrase errada, chave local diferente ou ficheiro inválido. Importa o Kit de Recuperação ou indica a passphrase.');
    }
    plain = decrypted;
  }
  try {
    validateDatabaseBuffer(plain);
  } catch {
    throw createHttpError(400, 'O ficheiro não é uma base de dados SQLite válida.');
  }

  // Backup pré-restauro da BD atual (encriptado, sem ficheiro em claro)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const preRestore = path.join(backupsDirectory(), `pre-restore-${stamp}.sqlite.enc`);
  await writeFileAtomic(preRestore, encryptCurrentBackup(createConsistentBackupBuffer()));

  if (isVaultEnabled()) {
    // Modo Cofre: trocar a BD em memória e persistir o .vault. Se a
    // persistência falhar, replaceVaultDatabase volta ao estado anterior.
    replaceVaultDatabase(plain);
    return { restored: true, pre_restore_backup: path.basename(preRestore), vault: true };
  }

  const dbPath = resolveDatabasePath();
  const staging = `${dbPath}.restore-tmp-${crypto.randomUUID()}`;
  const stagingHandle = await fs.open(staging, 'w', 0o600);
  try {
    await stagingHandle.writeFile(plain);
    await stagingHandle.sync();
  } finally {
    await stagingHandle.close();
  }
  try { fsSync.chmodSync(staging, 0o600); } catch { /* Windows */ }
  const rollbackPath = `${dbPath}.pre-restore-rollback`;
  closeDatabase();
  try {
    if (fsSync.existsSync(dbPath)) fsSync.renameSync(dbPath, rollbackPath);
    for (const suffix of ['-wal', '-shm']) {
      try { fsSync.unlinkSync(dbPath + suffix); } catch { /* não existe */ }
    }
    fsSync.renameSync(staging, dbPath);
    try { fsSync.chmodSync(dbPath, 0o600); } catch { /* Windows */ }
    try {
      const dirFd = fsSync.openSync(path.dirname(dbPath), 'r');
      try { fsSync.fsyncSync(dirFd); } finally { fsSync.closeSync(dirFd); }
    } catch { /* Windows */ }
    initDatabase();
    validateDatabaseBuffer(serializeDatabase());
    try { fsSync.unlinkSync(rollbackPath); } catch { /* já removido */ }
  } catch (error) {
    try { closeDatabase(); } catch { /* já fechada */ }
    try { fsSync.unlinkSync(staging); } catch { /* já movido */ }
    try { fsSync.unlinkSync(dbPath); } catch { /* parcial */ }
    if (fsSync.existsSync(rollbackPath)) fsSync.renameSync(rollbackPath, dbPath);
    initDatabase();
    throw createHttpError(400, 'O restauro falhou e a base de dados anterior foi reposta.');
  }
  return { restored: true, pre_restore_backup: path.basename(preRestore) };
}

// Restauro fecha o gate de escrita do início ao fim: escritas concorrentes
// durante os awaits (backup pré-restauro, staging) recebem 503 em vez de
// serem aceites e perdidas na troca. O audit regista-se já com gate aberto.
export async function restoreBackup(buffer, passphrase = '') {
  if (isDatabaseWriteGateClosed()) {
    throw createHttpError(503, 'Restauro em curso. Aguarda um momento e tenta outra vez.');
  }
  setDatabaseWriteGate(true);
  let result;
  try {
    result = await restoreBackupInner(buffer, passphrase);
  } finally {
    setDatabaseWriteGate(false);
  }
  logAudit('RESTORE', 'backup', null, {
    pre_restore_backup: result.pre_restore_backup, ...(result.vault ? { vault: true } : {})
  });
  flushVault();
  return result;
}
