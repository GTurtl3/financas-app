// Imports
import { Router } from 'express';
import * as personController from '../controllers/personController.js';

// Variables
const router = Router();

// Routes
router.get('/', personController.getAll);
router.get('/discover', personController.discover);
router.get('/cleanup-preview', personController.cleanupPreview);
router.post('/cleanup', personController.cleanupApply);
router.post('/cleanup-undo', personController.cleanupUndo);
router.post('/bulk', personController.bulkCreate);
router.post('/bulk-undo', personController.bulkUndo);
router.post('/delete-undo', personController.deleteUndo);
router.get('/:id', personController.getOne);
router.get('/:id/suggestions', personController.getSuggestions);
router.get('/:id/linkable-transactions', personController.getLinkableTransactions);
router.post('/:id/link-transactions', personController.linkTransactions);
router.post('/', personController.create);
router.put('/:id', personController.update);
router.delete('/:id', personController.remove);

export default router;