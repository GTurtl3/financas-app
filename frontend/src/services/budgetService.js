// Imports
import { apiClient } from './apiClient.js';

// Main Logic
export const budgetService = {
  getAll() {
    return apiClient.get('/budgets');
  },
  getStatus(month) {
    return apiClient.get('/budgets/status', month ? { month } : {});
  },
  create(payload) {
    return apiClient.post('/budgets', payload, { idempotencyKey: true });
  },
  update(id, payload) {
    return apiClient.put(`/budgets/${id}`, payload);
  },
  remove(id) {
    return apiClient.delete(`/budgets/${id}`);
  }
};
