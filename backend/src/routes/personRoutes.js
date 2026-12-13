// Imports
import { Router } from 'express';
import * as personController from '../controllers/personController.js';

// Variables
const router = Router();

// Routes
router.get('/', personController.getAll);
router.get('/discover', personController.discover);
router.post('/bulk', personController.bulkCreate);
router.get('/:id', personController.getOne);
router.get('/:id/suggestions', personController.getSuggestions);
router.post('/', personController.create);
router.put('/:id', personController.update);
router.delete('/:id', personController.remove);

export default router;