// Imports
import { Router } from 'express';
import * as automationController from '../controllers/automationController.js';

// Variables
const router = Router();

// Routes
router.post('/auto-organize', automationController.runAutoOrganize);

export default router;