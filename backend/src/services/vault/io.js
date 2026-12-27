// Imports
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { resolveDatabasePath, vaultPathFor } from '../../db/database.js';
import { ensurePrivateDirectory, restrictPath } from '../../utils/permissions.js';

// --- Paths ---
export function databasePath() {
  return resolveDatabasePath();
}
export function vaultPath() {
  return vaultPathFor(databasePath());
}
export function previousVaultPath() {
  return `${vaultPath()}.prev`;
}
export function preVaultBackupPath() {
  return `${databasePath()}.pre-vault.bak`;
}

// --- Helpers ---
export function fsyncDirectory(dir) {
  try {
    const fd = fs.openSync(dir, 'r');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  } catch { /* Windows não permite fsync de diretório */ }
}

// Escrita atómica do Cofre: tmp na mesma pasta, fsync, geração anterior
// guardada em .prev, rename, fsync da pasta. Um crash deixa sempre uma
// geração íntegra (atual ou anterior) para desbloquear.
export function writeVaultAtomic(buffer) {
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

export function writePlainAtomic(buffer, target) {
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

