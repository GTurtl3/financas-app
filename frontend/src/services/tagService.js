// Imports
import { apiClient } from './apiClient.js';

// Main Logic
export const tagService = {
  getAll() {
    return apiClient.get('/tags');
  },
  create(payload) {
    return apiClient.post('/tags', payload, { idempotencyKey: true });
  },
  update(id, payload) {
    return apiClient.put(`/tags/${id}`, payload);
  },
  remove(id) {
    return apiClient.delete(`/tags/${id}`);
  }
};