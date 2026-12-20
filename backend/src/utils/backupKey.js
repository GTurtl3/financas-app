// Imports
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Variables
const KEY_LENGTH = 32;

// --- Helpers ---
function restrict(filePath, mode) {
  try { fs.chmodSync(filePath, mode); } catch { /* Windows ignora modos POSIX */ }
}

function decodeKey(text) {
  const key = Buffer.from(String(text || '').trim(), 'base64');
  if (key.length !== KEY_LENGTH) throw new Error('Chave de backup inválida.');
  return key;
}

// --- Public API ---
export function backupKeyPath(databasePath) {
  // Fora de backups/: copiar só a pasta de backups não leva a chave.
  return path.join(path.dirname(databasePath), 'backup.key');
}

export function readBackupKey(databasePath) {
  const keyPath = backupKeyPath(databasePath);
  if (!fs.existsSync(keyPath)) return null;
  restrict(keyPath, 0o600);
  return decodeKey(fs.readFileSync(keyPath, 'utf-8'));
}

export function ensureBackupKey(databasePath) {
  const existing = readBackupKey(databasePath);
  if (existing) return existing;
  const keyPath = backupKeyPath(databasePath);
  fs.mkdirSync(path.dirname(keyPath), { recursive: true });
  restrict(path.dirname(keyPath), 0o700);
  const key = crypto.randomBytes(KEY_LENGTH);
  try {
    fs.writeFileSync(keyPath, `${key.toString('base64')}\n`, { mode: 0o600, flag: 'wx' });
  } catch (error) {
    if (error.code === 'EEXIST') return readBackupKey(databasePath);
    throw error;
  }
  restrict(keyPath, 0o600);
  return key;
}

export function exportRecoveryKit(databasePath) {
  const key = ensureBackupKey(databasePath);
  return {
    format: 'financas-recovery-kit-v1',
    created_at: new Date().toISOString(),
    backup_key: key.toString('base64'),
    note: 'Guarda este kit fora do computador. Quem tiver esta chave consegue desencriptar os backups .sqlite.enc.'
  };
}

// Chaves anteriores preservadas em importações do Kit: backups antigos
// continuam desencriptáveis mesmo depois de trocar a chave atual.
export function listPreservedBackupKeys(databasePath) {
  const dir = path.dirname(backupKeyPath(databasePath));
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.startsWith('backup.key.previous-'))
    .sort()
    .flatMap((name) => {
      try { return [decodeKey(fs.readFileSync(path.join(dir, name), 'utf-8'))]; }
      catch { return []; }
    });
}

export function importRecoveryKit(databasePath, kit) {
  const raw = typeof kit === 'string' ? kit.trim() : kit?.backup_key;
  let key;
  if (typeof raw === 'string' && raw.startsWith('{')) {
    key = decodeKey(JSON.parse(raw).backup_key);
  } else {
    key = decodeKey(raw);
  }
  const keyPath = backupKeyPath(databasePath);
  fs.mkdirSync(path.dirname(keyPath), { recursive: true });
  restrict(path.dirname(keyPath), 0o700);
  // Nunca perder a chave antiga: sem ela, backups .enc anteriores ficam
  // ilegíveis. Preservar (0600) antes de substituir, salvo se for a mesma.
  let preservedPrevious = false;
  const existing = readBackupKey(databasePath);
  if (existing && !crypto.timingSafeEqual(existing, key)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const preservedPath = `${keyPath}.previous-${stamp}-${crypto.randomUUID().slice(0, 8)}`;
    fs.copyFileSync(keyPath, preservedPath);
    restrict(preservedPath, 0o600);
    preservedPrevious = true;
  }
  const staging = `${keyPath}.tmp-${crypto.randomUUID()}`;
  const fd = fs.openSync(staging, 'w', 0o600);
  try {
    fs.writeFileSync(fd, `${key.toString('base64')}\n`);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  restrict(staging, 0o600);
  fs.renameSync(staging, keyPath);
  restrict(keyPath, 0o600);
  return { imported: true, preserved_previous: preservedPrevious };
}
