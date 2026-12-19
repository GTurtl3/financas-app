// Imports
import fs from 'node:fs';
import path from 'node:path';

// --- Public API ---
export const DIR_MODE = 0o700;
export const FILE_MODE = 0o600;

export function restrictPath(filePath, mode) {
  try { fs.chmodSync(filePath, mode); return true; } catch { return false; }
}

export function ensurePrivateDirectory(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true, mode: DIR_MODE });
  restrictPath(dirPath, DIR_MODE);
  return dirPath;
}

export function sensitivePaths(databasePath) {
  const dir = path.dirname(databasePath);
  return [
    { name: 'data_dir', path: dir, expected: DIR_MODE },
    { name: 'database', path: databasePath, expected: FILE_MODE },
    { name: 'database_wal', path: `${databasePath}-wal`, expected: FILE_MODE },
    { name: 'database_shm', path: `${databasePath}-shm`, expected: FILE_MODE },
    { name: 'backup_key', path: path.join(dir, 'backup.key'), expected: FILE_MODE },
    { name: 'instance_secret', path: path.join(dir, 'instance.secret'), expected: FILE_MODE },
    { name: 'auth_settings', path: path.join(dir, 'auth-settings.json'), expected: FILE_MODE },
    { name: 'auth_sessions', path: path.join(dir, 'auth-sessions.json'), expected: FILE_MODE },
    { name: 'vault', path: `${databasePath}.vault`, expected: FILE_MODE },
    { name: 'vault_previous', path: `${databasePath}.vault.prev`, expected: FILE_MODE },
    { name: 'pre_vault_backup', path: `${databasePath}.pre-vault.bak`, expected: FILE_MODE },
    { name: 'backups_dir', path: path.join(dir, 'backups'), expected: DIR_MODE }
  ];
}

// Aplica 0700/0600 a tudo o que existe (POSIX). No Windows os modos são
// ignorados — a ACL é tratada pelo launcher (icacls); aqui só reportamos.
export function hardenSensitivePaths(databasePath) {
  for (const entry of sensitivePaths(databasePath)) {
    if (fs.existsSync(entry.path)) restrictPath(entry.path, entry.expected);
  }
  const backupsDir = path.join(path.dirname(databasePath), 'backups');
  try {
    for (const name of fs.readdirSync(backupsDir)) {
      restrictPath(path.join(backupsDir, name), FILE_MODE);
    }
  } catch { /* sem pasta de backups ainda */ }
}

export function auditSensitivePaths(databasePath) {
  const windows = process.platform === 'win32';
  return sensitivePaths(databasePath).map((entry) => {
    let mode = null;
    try { mode = fs.statSync(entry.path).mode & 0o777; } catch { /* não existe */ }
    return {
      name: entry.name,
      exists: mode !== null,
      mode: mode === null ? null : mode.toString(8).padStart(3, '0'),
      expected: entry.expected.toString(8).padStart(3, '0'),
      // No Windows não há modos POSIX fiáveis: estado desconhecido, não "ok".
      ok: windows || mode === null ? null : (mode & ~entry.expected) === 0
    };
  });
}
