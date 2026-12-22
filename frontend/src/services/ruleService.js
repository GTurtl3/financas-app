// Imports
import { apiClient } from './apiClient.js';

// Main Logic
export const ruleService = {
  getAll() {
    return apiClient.get('/rules');
  },
  create(payload) {
    return apiClient.post('/rules', payload, { idempotencyKey: true });
  },
  update(id, payload) {
    return apiClient.put(`/rules/${id}`, payload);
  },
  remove(id) {
    return apiClient.delete(`/rules/${id}`);
  },
  applyRetroactively() {
    return apiClient.post('/rules/apply', {}, { idempotencyKey: true });
  }
};