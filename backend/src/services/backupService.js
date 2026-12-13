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