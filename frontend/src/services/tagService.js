import { t } from '../i18n/index.js';
// Imports
import { apiClient } from './apiClient.js';

// Main Logic
export const tagService = {
  getAll() {
    return apiClient.get('/tags');
  },
  create(payload) {
    return apiClient.post('/tags', payload);
  },
  update(id, payload) {
    return apiClient.put(t("/tags/{0}", [id]), payload);
  },
  remove(id) {
    return apiClient.delete(t("/tags/{0}", [id]));
  }
};