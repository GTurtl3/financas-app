// Imports
import { Router } from 'express';
import * as auditService from '../services/auditService.js';

const router = Router();

router.get('/', (req, res, next) => {
  try { res.json(auditService.listAudit(Number(req.query.limit) || 50)); } catch (e) { next(e); }
});
router.post('/:id/undo', (req, res, next) => {
  try { res.json(auditService.undoAuditEntry(Number(req.params.id), { force: req.body?.force === true })); } catch (e) { next(e); }
});

export default router;
