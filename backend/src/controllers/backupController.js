// Imports
import * as backupService from '../services/backupService.js';

// Main Logic
export async function downloadBackup(req, res, next) {
  let createdPath = null;
  try {
    const { tempPath, downloadFilename } = await backupService.createConsistentBackupFile();
    createdPath = tempPath;

    res.download(tempPath, downloadFilename, async (downloadError) => {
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