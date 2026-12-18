// Imports
import * as budgetService from '../services/budgetService.js';

// Helper Methods
function wrap(handler, status = 200) {
  return (req, res, next) => {
    try {
      const result = handler(req);
      if (status === 204) res.status(204).send();
      else res.status(status).json(result);
    } catch (error) {
      next(error);
    }
  };
}

// Main Logic
export const getAll = wrap(() => budgetService.listBudgets());
export const getStatus = wrap((req) => budgetService.budgetStatus(req.query.month));
export const create = wrap((req) => budgetService.createBudget(req.body), 201);
export const update = wrap((req) => budgetService.updateBudget(Number(req.params.id), req.body));
export const remove = wrap((req) => budgetService.deleteBudget(Number(req.params.id)), 204);
