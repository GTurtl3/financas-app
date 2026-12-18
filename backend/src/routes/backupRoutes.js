// Imports
import { Router } from 'express';
import multer from 'multer';
import * as backupController from '../controllers/backupController.js';

// Variables
const router = Router();

// Routes
router.get('/download', backupController.downloadBackup);
router.post('/download', backupController.downloadBackup);
router.get('/settings', backupController.getSettings);
router.put('/settings', backupController.updateSettings);
router.post('/run-now', backupController.runNow);
router.post('/restore', multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } }).single('file'), backupController.restore);

export default router;