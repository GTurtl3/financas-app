// Imports
import { Router } from 'express';
import * as budgetController from '../controllers/budgetController.js';

// Variables
const router = Router();

// Routes
router.get('/', budgetController.getAll);
router.get('/status', budgetController.getStatus);
router.post('/', budgetController.create);
router.put('/:id', budgetController.update);
router.delete('/:id', budgetController.remove);

export default router;
