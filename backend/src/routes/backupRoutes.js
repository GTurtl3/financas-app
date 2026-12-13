// Imports
import { Router } from 'express';
import * as backupController from '../controllers/backupController.js';

// Variables
const router = Router();

// Routes
router.get('/download', backupController.downloadBackup);

export default router;