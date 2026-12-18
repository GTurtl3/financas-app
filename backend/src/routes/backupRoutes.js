// Imports
import { Router } from 'express';
import * as backupController from '../controllers/backupController.js';

// Variables
const router = Router();

// Routes
router.get('/download', backupController.downloadBackup);
router.post('/download', backupController.downloadBackup);

export default router;