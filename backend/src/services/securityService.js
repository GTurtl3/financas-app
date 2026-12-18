// Imports
import fs from 'node:fs';
import path from 'node:path';
import { resolveDatabasePath } from '../db/database.js';
import { auditSensitivePaths, hardenSensitivePaths } from '../utils/permissions.js';
import { getAutoBackupSettings } from './backupService.js';
import { getVaultStatus } from './vaultService.js';

// --- Helpers ---
function diskEncryptionHint() {
  // Não dá para provar BitLocker/FileVault/LUKS de forma fiável sem
  // privilégios: reportar desconhecido e deixar a recomendação na UI.
  return { status: 'unknown', recommendation: 'disk_encryption' };
}

function backupsSummary(databasePath) {
  const dir = path.join(path.dirname(databasePath), 'backups');
  let files = [];
  try { files = fs.readdirSync(dir).filter((name) => name.endsWith('.enc')); } catch { /* sem backups */ }
  let settings = null;
  try { settings = getAutoBackupSettings(); } catch { /* Cofre bloqueado */ }
  return {
    encrypted: true,
    key_present: settings?.key_present ?? null,
    auto_enabled: settings?.enabled ?? null,
    last_run_at: settings?.last_run_at ?? null,
    stored_count: files.length
  };
}

// --- Public API ---
function databaseWritable(databasePath) {
  try {
    fs.accessSync(path.dirname(databasePath), fs.constants.W_OK);
    for (const file of [databasePath, `${databasePath}.vault`]) {
      if (fs.existsSync(file)) fs.accessSync(file, fs.constants.W_OK);
    }
    return true;
  } catch {
    return false;
  }
}

export function getSecurityStatus(auth) {
  const databasePath = resolveDatabasePath();
  hardenSensitivePaths(databasePath);
  const permissions = auditSensitivePaths(databasePath);
  return {
    platform: process.platform,
    auth: {
      enabled: !auth?.disabled,
      pin_set: auth ? auth.pinSet() : false,
      sessions: auth ? auth.listSessions(null).length : 0
    },
    backups: backupsSummary(databasePath),
    permissions,
    permissions_ok: permissions.every((entry) => entry.ok !== false),
    disk: diskEncryptionHint(),
    vault: getVaultStatus(),
    database_writable: databaseWritable(databasePath),
    database_encrypted_at_rest: getVaultStatus().enabled
  };
}
