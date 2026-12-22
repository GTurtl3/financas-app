// Imports
import { apiClient } from './apiClient.js';

// Main Logic
export const planningService = {
  getRecurring() {
    return apiClient.get('/planning/recurring');
  },
  createRecurring(payload) {
    return apiClient.post('/planning/recurring', payload, { idempotencyKey: true });
  },
  updateRecurring(id, payload) {
    return apiClient.put(`/planning/recurring/${id}`, payload);
  },
  removeRecurring(id) {
    return apiClient.delete(`/planning/recurring/${id}`);
  },
  generateBill(recurringId) {
    return apiClient.post(`/planning/recurring/${recurringId}/generate-bill`, {}, { idempotencyKey: true });
  },
  getBills() {
    return apiClient.get('/planning/bills');
  },
  createBill(payload) {
    return apiClient.post('/planning/bills', payload, { idempotencyKey: true });
  },
  updateBill(id, payload) {
    return apiClient.put(`/planning/bills/${id}`, payload);
  },
  removeBill(id) {
    return apiClient.delete(`/planning/bills/${id}`);
  },
  getForecast(days) {
    return apiClient.get('/planning/forecast', { days });
  },
  getReconcileSuggestions() {
    return apiClient.get('/planning/reconcile/suggestions');
  },
  confirmReconcile(payload) {
    return apiClient.post('/planning/reconcile/confirm', payload, { idempotencyKey: true });
  }
};
