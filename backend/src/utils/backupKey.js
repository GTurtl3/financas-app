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
  const staging = `${keyPath}.tmp-${crypto.randomUUID()}`;
  fs.writeFileSync(staging, `${key.toString('base64')}\n`, { mode: 0o600 });
  restrict(staging, 0o600);
  fs.renameSync(staging, keyPath);
  restrict(keyPath, 0o600);
  return { imported: true };
}
