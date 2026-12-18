// Imports
import * as planningService from '../services/planningService.js';

// Helper Methods
function wrap(handler, status = 200) {
  return (req, res, next) => {
    try {
      const result = handler(req);
      if (status === 204) {
        res.status(204).send();
      } else {
        res.status(status).json(result);
      }
    } catch (error) {
      next(error);
    }
  };
}

// Main Logic
export const getRecurring = wrap(() => planningService.listRecurring());
export const createRecurring = wrap((req) => planningService.createRecurring(req.body), 201);
export const updateRecurring = wrap((req) => planningService.updateRecurring(Number(req.params.id), req.body));
export const deleteRecurring = wrap((req) => planningService.deleteRecurring(Number(req.params.id)), 204);
export const generateBill = wrap((req) => planningService.generateBillFromRecurring(Number(req.params.id)), 201);

export const getBills = wrap(() => planningService.listBills());
export const createBill = wrap((req) => planningService.createBill(req.body), 201);
export const updateBill = wrap((req) => planningService.updateBill(Number(req.params.id), req.body));
export const deleteBill = wrap((req) => planningService.deleteBill(Number(req.params.id)), 204);

export const getForecast = wrap((req) => planningService.forecast(req.query.days));
export const getReconcileSuggestions = wrap(() => planningService.reconcileSuggestions());
export const confirmReconcile = wrap((req) => planningService.confirmReconcile(req.body));
