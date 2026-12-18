// Imports
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { getDatabase } from '../db/database.js';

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
export async function createConsistentBackupFile() {
  const db = getDatabase();
  const tempPath = buildTempBackupPath();
  const downloadFilename = buildDownloadFilename();

  await db.backup(tempPath);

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
import { closeDatabase, initDatabase, resolveDatabasePath } from '../db/database.js';
import { decryptBackupBuffer, encryptBackupBuffer } from '../utils/backupCrypto.js';
import { createHttpError } from '../utils/validation.js';
import { logAudit } from './auditService.js';

function getSetting(key, fallback = null) {
  const row = getDatabase().prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

function setSetting(key, value) {
  getDatabase().prepare(
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, String(value));
}

export function getAutoBackupSettings() {
  return {
    enabled: getSetting('auto_backup_enabled', '0') === '1',
    interval_hours: Number(getSetting('auto_backup_interval_hours', '24')),
    last_run_at: getSetting('auto_backup_last_run_at'),
    encrypted: Boolean(process.env.BACKUP_PASSPHRASE),
    note: process.env.BACKUP_PASSPHRASE
      ? 'Backups automáticos encriptados com BACKUP_PASSPHRASE do ambiente.'
      : 'Sem BACKUP_PASSPHRASE no ambiente, o backup automático sai em claro. Define a variável para encriptar; a passphrase nunca é guardada na BD.'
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
  return dir;
}

export async function runAutoBackup({ force = false } = {}) {
  const settings = getAutoBackupSettings();
  if (!settings.enabled && !force) return { skipped: true, reason: 'disabled' };
  if (!force && settings.last_run_at) {
    const elapsedHours = (Date.now() - new Date(settings.last_run_at).getTime()) / 3600000;
    if (elapsedHours < settings.interval_hours) return { skipped: true, reason: 'not_due' };
  }

  const { tempPath } = await createConsistentBackupFile();
  try {
    const plain = await fs.readFile(tempPath);
    const passphrase = process.env.BACKUP_PASSPHRASE;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = passphrase
      ? `financas-auto-${stamp}.sqlite.enc`
      : `financas-auto-${stamp}.sqlite`;
    const target = path.join(backupsDirectory(), filename);
    await fs.writeFile(target, passphrase ? encryptBackupBuffer(plain, passphrase) : plain, { mode: 0o600 });

    // Manter os 10 backups automáticos mais recentes
    const files = fsSync.readdirSync(backupsDirectory())
      .filter((f) => f.startsWith('financas-auto-')).sort();
    for (const old of files.slice(0, Math.max(0, files.length - 10))) {
      fsSync.unlinkSync(path.join(backupsDirectory(), old));
    }

    setSetting('auto_backup_last_run_at', new Date().toISOString());
    logAudit('AUTO_BACKUP', 'backup', null, { filename, encrypted: Boolean(passphrase) });
    return { skipped: false, filename, encrypted: Boolean(passphrase) };
  } finally {
    await removeTempFile(tempPath);
  }
}

export function startAutoBackupScheduler() {
  const tick = () => { runAutoBackup().catch(() => {}); };
  tick();
  const timer = setInterval(tick, 30 * 60 * 1000);
  timer.unref?.();
  return timer;
}

export async function restoreBackup(buffer, passphrase = '') {
  let plain = buffer;
  const isEncrypted = buffer.subarray(0, 64).toString('utf-8').includes('FINANCAS-BACKUP-ENC');
  if (isEncrypted) {
    if (!passphrase) throw createHttpError(400, 'Este backup está encriptado: indica a passphrase.');
    try {
      plain = decryptBackupBuffer(buffer, passphrase);
    } catch {
      throw createHttpError(400, 'Passphrase errada ou ficheiro encriptado inválido.');
    }
  }
  if (!plain.subarray(0, 16).toString('utf-8').startsWith('SQLite format 3')) {
    throw createHttpError(400, 'O ficheiro não é uma base de dados SQLite válida.');
  }

  // Backup pré-restauro da BD atual
  const { tempPath } = await createConsistentBackupFile();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const preRestore = path.join(backupsDirectory(), `pre-restore-${stamp}.sqlite`);
  await fs.copyFile(tempPath, preRestore);
  await removeTempFile(tempPath);

  const dbPath = resolveDatabasePath();
  const staging = `${dbPath}.restore-tmp`;
  await fs.writeFile(staging, plain, { mode: 0o600 });
  closeDatabase();
  for (const suffix of ['-wal', '-shm']) {
    try { fsSync.unlinkSync(dbPath + suffix); } catch { /* não existe */ }
  }
  fsSync.renameSync(staging, dbPath);
  initDatabase();
  logAudit('RESTORE', 'backup', null, { pre_restore_backup: path.basename(preRestore) });
  return { restored: true, pre_restore_backup: path.basename(preRestore) };
}
