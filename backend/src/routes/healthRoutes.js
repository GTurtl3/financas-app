// Imports
import { Router } from 'express';
import { getHealthStatus } from '../controllers/healthController.js';

// Variables
const router = Router();

// Routes
router.get('/', getHealthStatus);

export default router;