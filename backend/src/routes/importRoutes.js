// Imports
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import * as importController from '../controllers/importController.js';
import { createHttpError } from '../utils/validation.js';

// Variables
const router = Router();
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
const ALLOWED_EXTENSIONS = ['.csv', '.xls', '.xlsx'];

// Helper Methods
function validateUploadedFile(req, file, cb) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    return cb(createHttpError(400, 'Formato de ficheiro inválido. Permitidos: .csv, .xls, .xlsx.'));
  }
  return cb(null, true);
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
  fileFilter: validateUploadedFile
});

function handleStatementUpload(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(createHttpError(400, 'O ficheiro excede o limite máximo de 5 MB.'));
      }
      return next(createHttpError(400, `Erro no upload do ficheiro: ${err.message}`));
    }
    return next(err);
  });
}

// Routes
router.post('/upload', handleStatementUpload, importController.uploadStatement);
router.get('/rule-suggestions', importController.getRuleSuggestions);
router.get('/quarantine', importController.getQuarantine);
router.get('/quarantine/count', importController.getQuarantineCount);
router.post('/quarantine/bulk-resolve', importController.bulkResolve);
router.post('/quarantine/:id/resolve', importController.resolveItem);

export default router;