// Imports
import { Router } from 'express';
import * as statsController from '../controllers/statsController.js';

// Variables
const router = Router();

// Routes
router.get('/dashboard', statsController.getDashboard);
router.get('/overview', statsController.getOverview);
router.get('/periods', statsController.getPeriods);

export default router;