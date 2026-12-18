// Imports
import { apiClient } from './apiClient.js';

// Main Logic
export const importService = {
  uploadStatement(accountId, file) {
    const formData = new FormData();
    formData.append('account_id', String(accountId));
    formData.append('file', file);
    return apiClient.uploadFormData('/imports/upload', formData);
  },

  getRuleSuggestions() { return apiClient.get('/imports/rule-suggestions'); },

  getQuarantine(accountId = null) {
    return apiClient.get('/imports/quarantine', { accountId });
  },

  getQuarantineCount() {
    return apiClient.get('/imports/quarantine/count');
  },

  resolveItem(id, payload) {
    return apiClient.post(`/imports/quarantine/${id}/resolve`, payload);
  },

  bulkResolve(ids, action) {
    return apiClient.post('/imports/quarantine/bulk-resolve', { ids, action });
  }
};