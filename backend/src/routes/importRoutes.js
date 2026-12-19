// Imports
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import * as importController from '../controllers/importController.js';
import { createHttpError } from '../utils/validation.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { importLimits } from '../utils/importSecurity.js';
import { sensitiveOperations } from '../middleware/idempotency.js';

// Variables
const MAX_FILE_SIZE_BYTES = importLimits().maxFileBytes;
const ALLOWED_EXTENSIONS = ['.csv', '.tsv', '.txt', '.xls', '.xlsx', '.ofx', '.qfx', '.qif', '.mt940', '.sta', '.pdf'];

// Helper Methods
function validateUploadedFile(req, file, cb) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    return cb(createHttpError(400, 'Formato de ficheiro inválido. Permitidos: CSV/TSV, XLS/XLSX, OFX/QFX, QIF, MT940 e PDF Santander.'));
  }
  return cb(null, true);
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES, files: importLimits().maxFiles, fields: 20, fieldSize: 64 * 1024 },
  fileFilter: validateUploadedFile
});
const uploadFields = upload.fields([
  { name: 'file', maxCount: 1 },
  { name: 'files', maxCount: importLimits().maxFiles }
]);

function handleStatementUpload(req, res, next) {
  uploadFields(req, res, (err) => {
    if (!err) {
      req.files = [...(req.files?.file || []), ...(req.files?.files || [])];
      req.file = req.files[0] || null;
    }
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(createHttpError(413, 'O ficheiro excede o limite máximo permitido.'));
      }
      return next(createHttpError(400, `Erro no upload do ficheiro: ${err.message}`));
    }
    return next(err);
  });
}

// --- Public API ---
export function createImportRouter() {
  const router = Router();
  const uploadLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 120 });
  // Upload/batch passam pelo mutex+cache de idempotência (Idempotency-Key);
  // preview é só leitura e fica de fora.
  const previewLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 120 });
  router.post('/upload', uploadLimiter, handleStatementUpload, sensitiveOperations.middleware('imports.upload'), importController.uploadStatement);
  router.post('/preview', previewLimiter, handleStatementUpload, importController.previewStatement);
  router.post('/upload-batch', uploadLimiter, handleStatementUpload, sensitiveOperations.middleware('imports.upload-batch'), importController.uploadBatch);
  router.post('/preview-batch', previewLimiter, handleStatementUpload, importController.previewBatch);
  router.get('/profiles', importController.getProfiles);
  router.post('/profiles', importController.createProfile);
  router.delete('/profiles/:id', importController.removeProfile);
  router.get('/rule-suggestions', importController.getRuleSuggestions);
  router.get('/quarantine', importController.getQuarantine);
  router.get('/quarantine/count', importController.getQuarantineCount);
  router.post('/quarantine/bulk-resolve', importController.bulkResolve);
  router.post('/quarantine/bulk-undo', importController.bulkUndo);
  router.post('/quarantine/:id/resolve', importController.resolveItem);

  return router;
}