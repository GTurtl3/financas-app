// Imports
import { Router } from 'express';
import multer from 'multer';
import * as backupController from '../controllers/backupController.js';
import { createRateLimiter } from '../middleware/rateLimit.js';

// Variables
const router = Router();

// Routes
router.get('/download', backupController.downloadBackup);
router.post('/download', backupController.downloadBackup);
router.get('/settings', backupController.getSettings);
router.put('/settings', backupController.updateSettings);
router.post('/run-now', backupController.runNow);
router.get('/recovery-kit', backupController.downloadRecoveryKit);
router.post('/recovery-kit/import', createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10 }), backupController.importRecoveryKit);
router.post('/restore', createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10 }), multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024, files: 1, fields: 5 } }).single('file'), backupController.restore);

export default router;