// Imports
import { Router } from 'express';
import multer from 'multer';
import * as backupController from '../controllers/backupController.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { sensitiveOperations } from '../middleware/idempotency.js';

// --- Public API ---
export function createBackupRouter(auth) {
  const router = Router();
  // Download, kit de recuperação, restauro e definições de backup são
  // operações sensíveis: exigem reautenticação recente (5 min). Ler as
  // definições (GET /settings) não exige — a UI carrega-as ao abrir.
  const recentAuth = auth.requireRecentAuth();
  const restoreUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 100 * 1024 * 1024, files: 1, fields: 5 }
  }).single('file');

  router.get('/download', recentAuth, backupController.downloadBackup);
  router.post('/download', recentAuth, backupController.downloadBackup);
  router.get('/settings', backupController.getSettings);
  router.put('/settings', recentAuth, backupController.updateSettings);
  router.post('/run-now', recentAuth, backupController.runNow);
  router.get('/recovery-kit', recentAuth, backupController.downloadRecoveryKit);
  router.post('/recovery-kit/import', recentAuth,
    createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10 }),
    backupController.importRecoveryKit);
  // Reauth antes do upload (não ler 100 MB para depois recusar);
  // idempotência depois do multer, para a impressão incluir o ficheiro.
  router.post('/restore', recentAuth,
    createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10 }),
    restoreUpload,
    sensitiveOperations.middleware('backup.restore'),
    backupController.restore);

  return router;
}
