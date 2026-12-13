// Imports
import { Router } from 'express';
import multer from 'multer';
import * as importController from '../controllers/importController.js';

// Variables
const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }
});

// Routes
router.post('/upload', upload.single('file'), importController.uploadStatement);
router.get('/quarantine', importController.getQuarantine);
router.get('/quarantine/count', importController.getQuarantineCount);
router.post('/quarantine/bulk-resolve', importController.bulkResolve);
router.post('/quarantine/:id/resolve', importController.resolveItem);

export default router;