// Imports
import fs from 'node:fs';
import path from 'node:path';
import { resolveDatabasePath } from '../db/database.js';
import { auditSensitivePaths, hardenSensitivePaths } from '../utils/permissions.js';
import { getAutoBackupSettings } from './backupService.js';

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
  const settings = getAutoBackupSettings();
  return {
    encrypted: true,
    key_present: settings.key_present,
    auto_enabled: settings.enabled,
    last_run_at: settings.last_run_at,
    stored_count: files.length
  };
}

// --- Public API ---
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
    database_encrypted_at_rest: false
  };
}
