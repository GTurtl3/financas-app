// Imports
import { apiClient } from './apiClient.js';

// Main Logic
export const debtService = {
  getAll(filters = {}) {
    return apiClient.get('/debts', filters);
  },
  createAvulsa(payload) {
    return apiClient.post('/debts', payload, { idempotencyKey: true });
  },
  splitTransaction(payload) {
    return apiClient.post('/debts/split', payload, { idempotencyKey: true });
  },
  update(id, payload) {
    return apiClient.put(`/debts/${id}`, payload);
  },
  remove(id) {
    return apiClient.delete(`/debts/${id}`);
  },
  createSettlement(payload) {
    return apiClient.post('/debts/settlements', payload, { idempotencyKey: true });
  },
  createBulkSettlements(personId, transactionIds) {
    return apiClient.post('/debts/settlements/bulk', { person_id: personId, transactionIds }, { idempotencyKey: true });
  },
  removeSettlement(id) {
    return apiClient.delete(`/debts/settlements/${id}`);
  }
};