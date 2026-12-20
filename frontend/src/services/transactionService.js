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
    return apiClient.post('/transactions', payload);
  },
  createTransfer(payload) {
    return apiClient.post('/transactions/transfer', payload);
  },
  linkPair(payload) {
    return apiClient.post('/transactions/link', payload);
  },
  bulkUpdate(payload) {
    return apiClient.patch('/transactions/bulk', payload);
  },
  bulkDelete(payload) {
    return apiClient.post('/transactions/bulk-delete', payload);
  },
  bulkUndo(batchId) {
    return apiClient.post('/transactions/bulk-undo', { batch_id: batchId });
  },
  autoLinkTransfers() {
    return apiClient.post('/transactions/auto-link-transfers', {});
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