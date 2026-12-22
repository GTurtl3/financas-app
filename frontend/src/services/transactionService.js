// Imports
import { apiClient } from './apiClient.js';

// Main Logic
export const transactionService = {
  getAll(filters = {}) {
    return apiClient.get('/transactions', filters);
  },
  getOne(id) {
    return apiClient.get(`/transactions/${id}`);
  },
  create(payload) {
    return apiClient.post('/transactions', payload, { idempotencyKey: true });
  },
  createTransfer(payload) {
    return apiClient.post('/transactions/transfer', payload, { idempotencyKey: true });
  },
  linkPair(payload) {
    return apiClient.post('/transactions/link', payload, { idempotencyKey: true });
  },
  bulkUpdate(payload) {
    return apiClient.patch('/transactions/bulk', payload);
  },
  bulkDelete(payload) {
    return apiClient.post('/transactions/bulk-delete', payload, { idempotencyKey: true });
  },
  bulkUndo(batchId) {
    return apiClient.post('/transactions/bulk-undo', { batch_id: batchId }, { idempotencyKey: true });
  },
  autoLinkTransfers() {
    return apiClient.post('/transactions/auto-link-transfers', {}, { idempotencyKey: true });
  },
  getUncategorizedGroups() {
    return apiClient.get('/transactions/uncategorized-groups');
  },
  update(id, payload) {
    return apiClient.put(`/transactions/${id}`, payload);
  },
  remove(id) {
    return apiClient.delete(`/transactions/${id}`);
  }
};