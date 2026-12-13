// Imports
import { Router } from 'express';
import * as categoryController from '../controllers/categoryController.js';

// Variables
const router = Router();

// Routes
router.get('/', categoryController.getAll);
router.post('/', categoryController.create);
router.put('/:id', categoryController.update);
router.delete('/:id', categoryController.remove);

export default router;