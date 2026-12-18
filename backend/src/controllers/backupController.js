// Imports
import fs from 'node:fs/promises';
import * as backupService from '../services/backupService.js';
import { encryptBackupBuffer } from '../utils/backupCrypto.js';
import { createHttpError } from '../utils/validation.js';

// Main Logic
export async function downloadBackup(req, res, next) {
  let createdPath = null;
  try {
    const { tempPath, downloadFilename } = await backupService.createConsistentBackupFile();
    createdPath = tempPath;

    const passphrase = req.body?.passphrase;
    if (passphrase) {
      if (String(passphrase).length < 8) {
        throw createHttpError(400, 'A passphrase do backup deve ter pelo menos 8 caracteres.');
      }
      const plain = await fs.readFile(tempPath);
      const encrypted = encryptBackupBuffer(plain, passphrase);
      await backupService.removeTempFile(createdPath);
      createdPath = null;
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${downloadFilename}.enc"`);
      return res.send(encrypted);
    }

    return res.download(tempPath, downloadFilename, async (downloadError) => {
      await backupService.removeTempFile(createdPath);
      if (downloadError && !res.headersSent) {
        next(downloadError);
      }
    });
  } catch (error) {
    await backupService.removeTempFile(createdPath);
    next(error);
  }
}
export function getSettings(req, res, next) {
  try { res.json(backupService.getAutoBackupSettings()); } catch (e) { next(e); }
}
export function updateSettings(req, res, next) {
  try { res.json(backupService.updateAutoBackupSettings(req.body || {})); } catch (e) { next(e); }
}
export async function runNow(req, res, next) {
  try { res.json(await backupService.runAutoBackup({ force: true })); } catch (e) { next(e); }
}
export async function restore(req, res, next) {
  try {
    if (!req.file) throw createHttpError(400, 'Nenhum ficheiro foi enviado.');
    if (req.body?.confirm !== 'RESTAURAR') {
      throw createHttpError(400, 'Confirmação em falta: escreve RESTAURAR para substituir a base de dados atual.');
    }
    res.json(await backupService.restoreBackup(req.file.buffer, req.body?.passphrase || ''));
  } catch (e) { next(e); }
}
