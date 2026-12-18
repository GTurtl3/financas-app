// Imports
import { Router } from 'express';
import * as planningController from '../controllers/planningController.js';

// Variables
const router = Router();

// Routes
router.get('/recurring', planningController.getRecurring);
router.post('/recurring', planningController.createRecurring);
router.put('/recurring/:id', planningController.updateRecurring);
router.delete('/recurring/:id', planningController.deleteRecurring);
router.post('/recurring/:id/generate-bill', planningController.generateBill);

router.get('/bills', planningController.getBills);
router.post('/bills', planningController.createBill);
router.put('/bills/:id', planningController.updateBill);
router.delete('/bills/:id', planningController.deleteBill);

router.get('/forecast', planningController.getForecast);
router.get('/reconcile/suggestions', planningController.getReconcileSuggestions);
router.post('/reconcile/confirm', planningController.confirmReconcile);

export default router;
