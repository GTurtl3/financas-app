// Imports
import { apiClient } from './apiClient.js';

// Main Logic
export const accountService = {
  getAll() {
    return apiClient.get('/accounts');
  },
  create(payload) {
    return apiClient.post('/accounts', payload, { idempotencyKey: true });
  },
  update(id, payload) {
    return apiClient.put(`/accounts/${id}`, payload);
  },
  remove(id) {
    return apiClient.delete(`/accounts/${id}`);
  },
  listCheckpoints(id) {
    return apiClient.get(`/accounts/${id}/checkpoints`);
  },
  createCheckpoint(id, payload) {
    return apiClient.post(`/accounts/${id}/checkpoints`, payload, { idempotencyKey: true });
  }
};