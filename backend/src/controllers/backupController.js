// Imports
import fs from 'node:fs/promises';
import * as backupService from '../services/backupService.js';
import { createHttpError } from '../utils/validation.js';

// Main Logic
export async function downloadBackup(req, res, next) {
  let createdPath = null;
  try {
    const { tempPath, downloadFilename } = await backupService.createConsistentBackupFile();
    createdPath = tempPath;

    const passphrase = req.body?.passphrase || '';
    if (passphrase && String(passphrase).length < 8) {
      throw createHttpError(400, 'A passphrase do backup deve ter pelo menos 8 caracteres.');
    }
    // Encriptado por omissão (v2): chave local e, se indicada, passphrase.
    const plain = await fs.readFile(tempPath);
    const encrypted = backupService.encryptCurrentBackup(plain, passphrase);
    await backupService.removeTempFile(createdPath);
    createdPath = null;
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${downloadFilename}.enc"`);
    return res.send(encrypted);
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

export function downloadRecoveryKit(req, res, next) {
  try {
    const kit = backupService.getRecoveryKit();
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="financas-kit-recuperacao.json"');
    res.send(JSON.stringify(kit, null, 2));
  } catch (e) { next(e); }
}
export function importRecoveryKit(req, res, next) {
  try {
    if (req.body?.confirm !== 'IMPORTAR') {
      throw createHttpError(400, 'Confirmação em falta: escreve IMPORTAR para substituir a chave de backup local.');
    }
    res.json(backupService.setRecoveryKit(req.body?.kit));
  } catch (e) { next(e); }
}
