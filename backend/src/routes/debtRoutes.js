// Imports
import { Router } from 'express';
import * as debtController from '../controllers/debtController.js';

// Variables
const router = Router();

// Routes
router.get('/', debtController.getAll);
router.post('/', debtController.createAvulsa);
router.post('/split', debtController.splitTransaction);
router.post('/settlements', debtController.createSettlement);
router.post('/settlements/bulk', debtController.createBulkSettlements);
router.delete('/settlements/:id', debtController.removeSettlement);
router.put('/:id', debtController.update);
router.delete('/:id', debtController.remove);

export default router;