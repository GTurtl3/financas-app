// Imports
import { Router } from 'express';
import * as ruleController from '../controllers/ruleController.js';

// Variables
const router = Router();

// Routes
router.get('/', ruleController.getAll);
router.post('/', ruleController.create);
router.post('/apply', ruleController.applyRetroactively);
router.put('/:id', ruleController.update);
router.delete('/:id', ruleController.remove);

export default router;