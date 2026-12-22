// Imports
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  checkpointDatabase,
  closeDatabase,
  getDatabase,
  initDatabase,
  initMemoryDatabase,
  isDatabaseOpen,
  isMemoryDatabase,
  registerDatabaseWriteHook,
  resolveDatabasePath,
  serializeDatabase,
  validateDatabaseBuffer,
  vaultPathFor
} from '../db/database.js';
import {
  createVault,
  decodeRecoveryKey,
  decryptVault,
  encryptVaultPayload,
  formatRecoveryKey,
  generateRecoveryKeyBytes,
  rewrapVaultPassphrase,
  rotateVaultDek,
  verifyVaultCredential
} from '../utils/vaultCrypto.js';
import { ensurePrivateDirectory, restrictPath } from '../utils/permissions.js';
import { createHttpError } from '../utils/validation.js';
import { logAudit } from './auditService.js';

// Variables
const PENDING_TTL_MS = 10 * 60 * 1000;
const PERSIST_DEBOUNCE_MS = 300;
let unlockedState = null; // { dek, wraps, generation, createdAt }
let dirty = false;
let persistTimer = null;
const pendingEnables = new Map();

// --- Paths ---
function databasePath() {
  return resolveDatabasePath();
}
function vaultPath() {
  return vaultPathFor(databasePath());
}
function previousVaultPath() {
  return `${vaultPath()}.prev`;
}
function preVaultBackupPath() {
  return `${databasePath()}.pre-vault.bak`;
}

// --- Helpers ---
function fsyncDirectory(dir) {
  try {
    const fd = fs.openSync(dir, 'r');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  } catch { /* Windows não permite fsync de diretório */ }
}

// Escrita atómica do Cofre: tmp na mesma pasta, fsync, geração anterior
// guardada em .prev, rename, fsync da pasta. Um crash deixa sempre uma
// geração íntegra (atual ou anterior) para desbloquear.
function writeVaultAtomic(buffer) {
  const target = vaultPath();
  ensurePrivateDirectory(path.dirname(target));
  const staging = `${target}.tmp-${crypto.randomUUID()}`;
  const fd = fs.openSync(staging, 'w', 0o600);
  try {
    fs.writeFileSync(fd, buffer);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  restrictPath(staging, 0o600);
  try {
    if (fs.existsSync(target)) fs.renameSync(target, previousVaultPath());
    fs.renameSync(staging, target);
  } catch (error) {
    try { fs.unlinkSync(staging); } catch { /* já removido */ }
    throw error;
  }
  restrictPath(target, 0o600);
  if (fs.existsSync(previousVaultPath())) restrictPath(previousVaultPath(), 0o600);
  fsyncDirectory(path.dirname(target));
}

function writePlainAtomic(buffer, target) {
  ensurePrivateDirectory(path.dirname(target));
  const staging = `${target}.tmp-${crypto.randomUUID()}`;
  const fd = fs.openSync(staging, 'w', 0o600);
  try {
    fs.writeFileSync(fd, buffer);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  restrictPath(staging, 0o600);
  fs.renameSync(staging, target);
  restrictPath(target, 0o600);
  fsyncDirectory(path.dirname(target));
}

function markDirty() {
  if (!unlockedState) return;
  dirty = true;
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      persistVaultSync();
    } catch (error) {
      console.error('[Cofre] Falha ao persistir:', error.message);
    }
  }, PERSIST_DEBOUNCE_MS);
  persistTimer.unref?.();
}

function clearPersistTimer() {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
}

function wipeUnlockedState() {
  clearPersistTimer();
  if (unlockedState?.dek) unlockedState.dek.fill(0);
  unlockedState = null;
  dirty = false;
  registerDatabaseWriteHook(null);
}

function assertConfirmation(confirm, accepted) {
  if (!accepted.includes(String(confirm || '').trim().toUpperCase())) {
    throw createHttpError(400, `Confirmação em falta: escreve ${accepted[0]} para continuar.`);
  }
}

function credentialFrom(body = {}) {
  return {
    passphrase: body.passphrase || '',
    recoveryKey: body.recovery_key || ''
  };
}

function readVaultCandidates() {
  const candidates = [];
  if (fs.existsSync(vaultPath())) {
    candidates.push({ source: 'current', buffer: fs.readFileSync(vaultPath()) });
  }
  if (fs.existsSync(previousVaultPath())) {
    candidates.push({ source: 'previous', buffer: fs.readFileSync(previousVaultPath()) });
  }
  return candidates;
}

function verifyCurrentCredential(body) {
  const candidates = readVaultCandidates();
  if (!candidates.length) throw createHttpError(400, 'O Cofre não está ativo.');
  let lastError = null;
  for (const candidate of candidates) {
    try {
      verifyVaultCredential(candidate.buffer, credentialFrom(body));
      return true;
    } catch (error) {
      lastError = error;
    }
  }
  throw createHttpError(401, lastError?.message || 'Credencial do Cofre incorreta.');
}

// --- Public API ---
export function getVaultStatus() {
  const enabled = fs.existsSync(vaultPath()) || fs.existsSync(previousVaultPath());
  return {
    enabled,
    locked: enabled && !unlockedState,
    unlocked: Boolean(unlockedState),
    generation: unlockedState?.generation || null,
    plain_present: fs.existsSync(databasePath()),
    pre_vault_backup_present: fs.existsSync(preVaultBackupPath())
  };
}

export function isVaultEnabled() {
  return getVaultStatus().enabled;
}

export function isVaultLocked() {
  return getVaultStatus().locked;
}

export function persistVaultSync({ force = false } = {}) {
  if (!unlockedState) return false;
  if (!dirty && !force) return false;
  const plain = serializeDatabase();
  const generation = unlockedState.generation + 1;
  const buffer = encryptVaultPayload(plain, {
    dek: unlockedState.dek,
    wraps: unlockedState.wraps,
    generation,
    createdAt: unlockedState.createdAt
  });
  writeVaultAtomic(buffer);
  unlockedState.generation = generation;
  dirty = false;
  return true;
}

export function flushVault() {
  clearPersistTimer();
  return persistVaultSync();
}

// Passo 1 da ativação: gera a Recovery Key e mostra-a uma vez. A migração
// só avança quando o utilizador a reintroduz (prova que a guardou).
export function prepareEnableVault() {
  if (isVaultEnabled()) throw createHttpError(400, 'O Cofre já está ativo.');
  for (const [id, pending] of pendingEnables) {
    if (pending.expiresAt <= Date.now()) {
      pending.recoveryKeyBytes.fill(0);
      pendingEnables.delete(id);
    }
  }
  const recoveryKeyBytes = generateRecoveryKeyBytes();
  const pendingId = crypto.randomUUID();
  pendingEnables.set(pendingId, {
    recoveryKeyBytes,
    expiresAt: Date.now() + PENDING_TTL_MS
  });
  return {
    pending_id: pendingId,
    recovery_key: formatRecoveryKey(recoveryKeyBytes),
    expires_in_seconds: PENDING_TTL_MS / 1000
  };
}

export function enableVault(body = {}) {
  if (isVaultEnabled()) throw createHttpError(400, 'O Cofre já está ativo.');
  assertConfirmation(body.confirm, ['ATIVAR COFRE', 'ENABLE VAULT']);
  const passphrase = String(body.passphrase || '');
  if (passphrase.length < 12) {
    throw createHttpError(400, 'A passphrase do Cofre deve ter pelo menos 12 caracteres.');
  }
  if (passphrase !== String(body.passphrase_confirm || '')) {
    throw createHttpError(400, 'A confirmação da passphrase não coincide.');
  }
  const pending = pendingEnables.get(String(body.pending_id || ''));
  if (!pending || pending.expiresAt <= Date.now()) {
    throw createHttpError(400, 'A Recovery Key expirou. Gera uma nova e tenta outra vez.');
  }
  let suppliedRecovery;
  try {
    suppliedRecovery = decodeRecoveryKey(body.recovery_key);
  } catch {
    throw createHttpError(400, 'A Recovery Key reintroduzida não coincide com a gerada.');
  }
  const recoveryMatches = suppliedRecovery.length === pending.recoveryKeyBytes.length
    && crypto.timingSafeEqual(suppliedRecovery, pending.recoveryKeyBytes);
  if (!recoveryMatches) {
    throw createHttpError(400, 'A Recovery Key reintroduzida não coincide com a gerada.');
  }
  if (fs.existsSync(preVaultBackupPath())) {
    throw createHttpError(400, 'Já existe um backup pré-Cofre (.pre-vault.bak). Trata-o antes de ativar o Cofre.');
  }

  // BD atual (em claro) aberta e consistente antes de migrar. Nunca é
  // automático: só chega aqui por ação explícita na UI.
  getDatabase();
  checkpointDatabase();
  const plain = serializeDatabase();
  const before = validateDatabaseBuffer(plain);
  const created = createVault(plain, {
    passphrase,
    recoveryKeyBytes: pending.recoveryKeyBytes
  });

  // Verificação completa antes de tocar na BD em claro: desencriptar com
  // passphrase e com Recovery Key e conferir integridade/contagens.
  for (const credential of [
    { passphrase },
    { recoveryKeyBytes: pending.recoveryKeyBytes }
  ]) {
    const check = decryptVault(created.buffer, credential);
    const counts = validateDatabaseBuffer(check.plain);
    check.dek.fill(0);
    if (counts.accounts !== before.accounts || counts.transactions !== before.transactions) {
      created.dek.fill(0);
      throw createHttpError(500, 'A verificação do Cofre falhou. A base de dados em claro não foi tocada.');
    }
  }

  writeVaultAtomic(created.buffer);
  const plainPath = databasePath();
  let renamedToBackup = false;
  try {
    closeDatabase();
    if (fs.existsSync(plainPath)) {
      fs.renameSync(plainPath, preVaultBackupPath());
      renamedToBackup = true;
      restrictPath(preVaultBackupPath(), 0o600);
    }
    for (const suffix of ['-wal', '-shm']) {
      try { fs.unlinkSync(plainPath + suffix); } catch { /* não existe */ }
    }
    if (renamedToBackup) {
      // .bak verificado: abre em leitura e passa integridade/estrutura.
      validateDatabaseBuffer(fs.readFileSync(preVaultBackupPath()));
    }
    initMemoryDatabase(plain);
  } catch (error) {
    // Rollback da migração: repor a BD em claro e remover o Cofre.
    try { closeDatabase(); } catch { /* já fechada */ }
    if (renamedToBackup && !fs.existsSync(plainPath)) {
      try { fs.renameSync(preVaultBackupPath(), plainPath); } catch { /* reportar abaixo */ }
    }
    for (const file of [vaultPath(), previousVaultPath()]) {
      try { fs.unlinkSync(file); } catch { /* não existe */ }
    }
    created.dek.fill(0);
    try { initDatabase(); } catch { /* arranque seguinte trata */ }
    throw createHttpError(500, `A migração para o Cofre falhou e foi revertida: ${error.message}`);
  }

  pendingEnables.delete(String(body.pending_id));
  pending.recoveryKeyBytes.fill(0);
  unlockedState = {
    dek: created.dek,
    wraps: created.wraps,
    generation: created.generation,
    createdAt: created.createdAt
  };
  registerDatabaseWriteHook(markDirty);
  dirty = true;
  logAudit('VAULT_ENABLE', 'vault', null, { generation: created.generation });
  flushVault();
  return {
    ...getVaultStatus(),
    pre_vault_backup: renamedToBackup ? path.basename(preVaultBackupPath()) : null
  };
}

export function unlockVault(body = {}) {
  if (!isVaultEnabled()) throw createHttpError(400, 'O Cofre não está ativo.');
  if (unlockedState && isMemoryDatabase()) return { ...getVaultStatus(), recovered_from_previous: false };
  const candidates = readVaultCandidates();
  let lastError = null;
  for (const candidate of candidates) {
    let decrypted = null;
    try {
      decrypted = decryptVault(candidate.buffer, credentialFrom(body));
      validateDatabaseBuffer(decrypted.plain);
      initMemoryDatabase(decrypted.plain);
      unlockedState = {
        dek: decrypted.dek,
        wraps: decrypted.wraps,
        generation: decrypted.generation,
        createdAt: decrypted.createdAt
      };
      registerDatabaseWriteHook(markDirty);
      dirty = true;
      if (candidate.source === 'previous' && fs.existsSync(vaultPath())) {
        // Atual corrompido: quarentenar antes do flush, senão a escrita
        // atómica renomeava-o sobre o .prev (a única geração boa).
        const quarantine = `${vaultPath()}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}`;
        try {
          fs.renameSync(vaultPath(), quarantine);
          restrictPath(quarantine, 0o600);
        } catch { /* flush seguinte ainda tenta; .prev pode ser substituído */ }
      }
      logAudit('VAULT_UNLOCK', 'vault', null, {
        generation: decrypted.generation,
        recovered_from_previous: candidate.source === 'previous'
      });
      flushVault();
      // Desbloqueio a partir do disco provado: o .bak em claro da migração
      // deixa de ser necessário e é removido.
      let removedPreVaultBackup = false;
      if (fs.existsSync(preVaultBackupPath())) {
        fs.unlinkSync(preVaultBackupPath());
        removedPreVaultBackup = true;
      }
      return {
        ...getVaultStatus(),
        recovered_from_previous: candidate.source === 'previous',
        removed_pre_vault_backup: removedPreVaultBackup
      };
    } catch (error) {
      lastError = error;
      if (decrypted?.dek) decrypted.dek.fill(0);
      wipeUnlockedState();
      try { closeDatabase(); } catch { /* já fechada */ }
      // Credencial errada não é corrupção: não cair para a geração anterior
      // com a mesma credencial errada mais do que o necessário — mas a
      // geração anterior tem os mesmos embrulhos, por isso tentar é seguro
      // e cobre o caso de ficheiro atual corrompido.
    }
  }
  throw createHttpError(401, lastError?.message || 'Não foi possível desbloquear o Cofre.');
}

export function resetVaultStateForDatabaseDeletion() {
  wipeUnlockedState();
}

export function lockVault() {
  if (!unlockedState) return getVaultStatus();
  flushVault();
  closeDatabase();
  wipeUnlockedState();
  return getVaultStatus();
}

export function disableVault(body = {}) {
  if (!isVaultEnabled()) throw createHttpError(400, 'O Cofre não está ativo.');
  if (!unlockedState || !isMemoryDatabase()) {
    throw createHttpError(423, 'Desbloqueia o Cofre antes de o desativar.');
  }
  assertConfirmation(body.confirm, ['DESATIVAR COFRE', 'DISABLE VAULT']);
  verifyCurrentCredential(body);
  if (fs.existsSync(databasePath())) {
    throw createHttpError(400, 'Já existe uma base de dados em claro junto ao Cofre. Trata-a antes de desativar.');
  }
  flushVault();
  const plain = serializeDatabase();
  validateDatabaseBuffer(plain);
  writePlainAtomic(plain, databasePath());
  // Verificar o ficheiro em claro já no sítio antes de apagar o Cofre.
  validateDatabaseBuffer(fs.readFileSync(databasePath()));
  closeDatabase();
  wipeUnlockedState();
  for (const file of [vaultPath(), previousVaultPath(), preVaultBackupPath()]) {
    try { fs.unlinkSync(file); } catch { /* não existe */ }
  }
  fsyncDirectory(path.dirname(databasePath()));
  initDatabase();
  logAudit('VAULT_DISABLE', 'vault', null, {});
  return getVaultStatus();
}

export function exportPlainDatabase(body = {}) {
  if (!isVaultEnabled()) throw createHttpError(400, 'O Cofre não está ativo.');
  if (!unlockedState || !isMemoryDatabase()) {
    throw createHttpError(423, 'Desbloqueia o Cofre antes de exportar.');
  }
  assertConfirmation(body.confirm, ['EXPORTAR', 'EXPORT']);
  verifyCurrentCredential(body);
  logAudit('VAULT_EXPORT_PLAIN', 'vault', null, {});
  flushVault();
  return serializeDatabase();
}

export function changeVaultPassphrase(body = {}) {
  if (!unlockedState || !isMemoryDatabase()) {
    throw createHttpError(423, 'Desbloqueia o Cofre antes de mudar a passphrase.');
  }
  verifyCurrentCredential({ passphrase: body.current_passphrase || '' });
  const newPassphrase = String(body.new_passphrase || '');
  if (newPassphrase.length < 12) {
    throw createHttpError(400, 'A passphrase do Cofre deve ter pelo menos 12 caracteres.');
  }
  if (newPassphrase !== String(body.new_passphrase_confirm || '')) {
    throw createHttpError(400, 'A confirmação da passphrase não coincide.');
  }
  const previousWraps = unlockedState.wraps;
  unlockedState.wraps = rewrapVaultPassphrase({
    dek: unlockedState.dek,
    wraps: previousWraps,
    newPassphrase
  });
  dirty = true;
  try {
    logAudit('VAULT_PASSPHRASE_CHANGE', 'vault', null, {});
    flushVault();
    // A geração anterior ainda tem os embrulhos antigos: removê-la e
    // persistir outra vez para o .prev nascer já com a passphrase nova.
    try { fs.unlinkSync(previousVaultPath()); } catch { /* sem anterior */ }
    persistVaultSync({ force: true });
  } catch (error) {
    unlockedState.wraps = previousWraps;
    throw error;
  }
  return getVaultStatus();
}

// Rodar a DEK: exige passphrase E Recovery Key atuais (verificadas uma a
// uma contra o ficheiro), gera DEK nova, persiste, apaga a geração
// anterior (ainda com a DEK antiga) e volta a persistir para o .prev
// nascer já rodado. Verifica o ficheiro final com as duas credenciais;
// em qualquer falha volta à DEK/embrulhos anteriores.
export function rotateVaultDataKey(body = {}) {
  if (!unlockedState || !isMemoryDatabase()) {
    throw createHttpError(423, 'Desbloqueia o Cofre antes de rodar a chave.');
  }
  assertConfirmation(body.confirm, ['RODAR CHAVE', 'ROTATE KEY']);
  const passphrase = String(body.passphrase || '');
  let recoveryKeyBytes;
  try {
    recoveryKeyBytes = decodeRecoveryKey(body.recovery_key);
  } catch {
    throw createHttpError(400, 'Recovery Key inválida. A rotação exige a passphrase e a Recovery Key atuais.');
  }
  // Cada credencial tem de desembrulhar sozinha a DEK atual.
  verifyCurrentCredential({ passphrase });
  verifyCurrentCredential({ recovery_key: body.recovery_key });
  const previous = { dek: unlockedState.dek, wraps: unlockedState.wraps };
  const rotated = rotateVaultDek({ passphrase, recoveryKeyBytes });
  recoveryKeyBytes.fill(0);
  unlockedState.dek = rotated.dek;
  unlockedState.wraps = rotated.wraps;
  dirty = true;
  try {
    flushVault();
    try { fs.unlinkSync(previousVaultPath()); } catch { /* sem anterior */ }
    persistVaultSync({ force: true });
    const onDisk = fs.readFileSync(vaultPath());
    verifyVaultCredential(onDisk, { passphrase });
    verifyVaultCredential(onDisk, { recoveryKey: body.recovery_key });
    logAudit('VAULT_DEK_ROTATE', 'vault', null, { generation: unlockedState.generation });
    flushVault();
  } catch (error) {
    const failedDek = unlockedState.dek;
    unlockedState.dek = previous.dek;
    unlockedState.wraps = previous.wraps;
    dirty = true;
    try {
      try { fs.unlinkSync(previousVaultPath()); } catch { /* sem anterior */ }
      persistVaultSync({ force: true });
      persistVaultSync({ force: true });
    } catch { /* manter erro original; .prev/currente verificáveis no unlock */ }
    failedDek.fill(0);
    throw error;
  }
  previous.dek.fill(0);
  return { ...getVaultStatus(), dek_rotated: true };
}

export function deletePreVaultBackup(body = {}) {
  assertConfirmation(body.confirm, ['APAGAR BACKUP', 'DELETE BACKUP']);
  if (isVaultEnabled() && !unlockedState) {
    throw createHttpError(423, 'Desbloqueia o Cofre antes de apagar o backup pré-Cofre.');
  }
  if (fs.existsSync(preVaultBackupPath())) fs.unlinkSync(preVaultBackupPath());
  if (isDatabaseOpen()) logAudit('VAULT_PRE_BACKUP_DELETE', 'vault', null, {});
  if (unlockedState) flushVault();
  return getVaultStatus();
}

// Substituição da BD em memória (restauro): valida, troca e persiste; se a
// persistência falhar, volta ao buffer anterior.
export function replaceVaultDatabase(plainBuffer) {
  if (!unlockedState || !isMemoryDatabase()) {
    throw createHttpError(423, 'Desbloqueia o Cofre antes de restaurar.');
  }
  validateDatabaseBuffer(plainBuffer);
  const previousPlain = serializeDatabase();
  try {
    initMemoryDatabase(plainBuffer);
    dirty = true;
    flushVault();
  } catch (error) {
    initMemoryDatabase(previousPlain);
    dirty = true;
    try { flushVault(); } catch { /* manter erro original */ }
    throw error;
  }
}

// Middleware: com o Cofre bloqueado, só entrada (auth/vault/health/
// segurança) responde; o resto devolve 423 sem tocar em dados.
export function createVaultGate() {
  return (req, res, next) => {
    if (!isVaultLocked()) return next();
    const open = ['/health', '/security/status'];
    if (open.includes(req.path)) return next();
    return res.status(423).json({
      error: 'Cofre bloqueado. Desbloqueia o Cofre para continuar.',
      code: 'VAULT_LOCKED'
    });
  };
}
