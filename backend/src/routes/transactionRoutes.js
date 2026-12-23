// Imports
import { Router } from 'express';
import * as transactionController from '../controllers/transactionController.js';

// Variables
const router = Router();

// Routes
router.get('/', transactionController.getAll);
// Rota estática antes de /:id, senão 'uncategorized-groups' é lido como id.
router.get('/uncategorized-groups', transactionController.getUncategorizedGroups);
router.get('/internal-transfer-pairs', transactionController.previewInternalTransfers);
router.get('/:id', transactionController.getOne);
router.post('/', transactionController.create);
router.post('/transfer', transactionController.createTransfer);
router.patch('/bulk', transactionController.bulkUpdate);
router.post('/bulk-delete', transactionController.bulkDelete);
router.post('/bulk-undo', transactionController.bulkUndo);
router.post('/auto-link-transfers', transactionController.autoLinkTransfers);
router.post('/auto-link-undo', transactionController.autoLinkUndo);
router.post('/link', transactionController.linkPair);
router.put('/:id', transactionController.update);
router.delete('/:id', transactionController.remove);

export default router;