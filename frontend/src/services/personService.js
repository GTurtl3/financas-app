// Imports
import { apiClient } from './apiClient.js';

// Main Logic
export const personService = {
  getAll() {
    return apiClient.get('/people');
  },
  getOne(id) {
    return apiClient.get(`/people/${id}`);
  },
  discover() {
    return apiClient.get('/people/discover');
  },
  cleanupPreview() {
    return apiClient.get('/people/cleanup-preview');
  },
  cleanup(ids) {
    return apiClient.post('/people/cleanup', { ids }, { idempotencyKey: true });
  },
  cleanupUndo(batchId) {
    return apiClient.post('/people/cleanup-undo', { batch_id: batchId }, { idempotencyKey: true });
  },
  bulkCreate(items) {
    return apiClient.post('/people/bulk', { items }, { idempotencyKey: true });
  },
  bulkUndo(batchId) {
    return apiClient.post('/people/bulk-undo', { batch_id: batchId }, { idempotencyKey: true });
  },
  getLinkableTransactions(personId, search = '', { limit = 100, offset = 0 } = {}) {
    return apiClient.get(`/people/${personId}/linkable-transactions`, { search, limit, offset });
  },
  linkTransactions(personId, transactionIds) {
    return apiClient.post(`/people/${personId}/link-transactions`, { transactionIds }, { idempotencyKey: true });
  },
  create(payload) {
    return apiClient.post('/people', payload, { idempotencyKey: true });
  },
  update(id, payload) {
    return apiClient.put(`/people/${id}`, payload);
  },
  remove(id) {
    return apiClient.delete(`/people/${id}`);
  }
};