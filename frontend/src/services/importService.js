// Imports
import { apiClient } from './apiClient.js';

// Main Logic
export const importService = {
  uploadStatement(accountId, file, options = {}) {
    const formData = new FormData();
    formData.append('account_id', String(accountId));
    formData.append('file', file);
    if (options.mapping) formData.append('mapping', JSON.stringify(options.mapping));
    if (options.profileId) formData.append('profile_id', String(options.profileId));
    if (options.saveProfileName) formData.append('save_profile_name', options.saveProfileName);
    return apiClient.uploadFormData('/imports/upload', formData);
  },

  previewStatement(file, options = {}) {
    const formData = new FormData();
    formData.append('file', file);
    if (options.mapping) formData.append('mapping', JSON.stringify(options.mapping));
    if (options.profileId) formData.append('profile_id', String(options.profileId));
    return apiClient.uploadFormData('/imports/preview', formData);
  },

  getProfiles() { return apiClient.get('/imports/profiles'); },
  deleteProfile(id) { return apiClient.delete(`/imports/profiles/${id}`); },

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