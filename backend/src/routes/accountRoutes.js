// Imports
import { Router } from 'express';
import * as accountController from '../controllers/accountController.js';

// Variables
const router = Router();

// Routes
router.get('/', accountController.getAll);
router.get('/:id/checkpoints', accountController.listCheckpoints);
router.post('/:id/checkpoints', accountController.createCheckpoint);
router.get('/:id', accountController.getOne);
router.post('/', accountController.create);
router.put('/:id', accountController.update);
router.delete('/:id', accountController.remove);

export default router;