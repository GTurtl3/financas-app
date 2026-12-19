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

export default router;
