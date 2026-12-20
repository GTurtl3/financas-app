// Imports
import { Router } from 'express';
import * as automationController from '../controllers/automationController.js';

// Variables
const router = Router();

// Routes
router.post('/auto-organize', automationController.runAutoOrganize);
router.get('/suggestions', automationController.getSuggestions);
router.post('/apply', automationController.applySuggestions);
router.post('/undo/:batchId', automationController.undoBatch);
router.post('/duplicates/dismiss', automationController.dismissDuplicate);
router.post('/duplicates/resolve', automationController.resolveDuplicates);
router.post('/duplicates/undo/:batchId', automationController.undoDuplicateAction);
router.post('/recurring-candidates/dismiss', automationController.dismissRecurring);
router.post('/recurring-candidates/create', automationController.createRecurringCandidate);

export default router;
