// Imports
import { apiClient } from './apiClient.js';

// Main Logic
export const categoryService = {
  getAll(type = null) {
    return apiClient.get('/categories', { type });
  },
  create(payload) {
    return apiClient.post('/categories', payload, { idempotencyKey: true });
  },
  update(id, payload) {
    return apiClient.put(`/categories/${id}`, payload);
  },
  remove(id) {
    return apiClient.delete(`/categories/${id}`);
  }
};