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
    return apiClient.uploadFormData('/imports/upload', formData, { idempotencyKey: true });
  },

  previewStatement(file, options = {}) {
    const formData = new FormData();
    if (options.accountId) formData.append('account_id', String(options.accountId));
    formData.append('file', file);
    if (options.mapping) formData.append('mapping', JSON.stringify(options.mapping));
    if (options.profileId) formData.append('profile_id', String(options.profileId));
    return apiClient.uploadFormData('/imports/preview', formData);
  },

  uploadBatch(accountId, files, options = {}) {
    const formData = new FormData();
    if (accountId) formData.append('account_id', String(accountId));
    for (const file of files) formData.append('files', file);
    if (options.createDetectedAccount) formData.append('create_detected_account', '1');
    if (options.mapping) formData.append('mapping', JSON.stringify(options.mapping));
    if (options.profileId) formData.append('profile_id', String(options.profileId));
    return apiClient.uploadFormData('/imports/upload-batch', formData, { idempotencyKey: true });
  },

  previewBatch(files, options = {}) {
    const formData = new FormData();
    if (options.accountId) formData.append('account_id', String(options.accountId));
    for (const file of files) formData.append('files', file);
    if (options.mapping) formData.append('mapping', JSON.stringify(options.mapping));
    if (options.profileId) formData.append('profile_id', String(options.profileId));
    return apiClient.uploadFormData('/imports/preview-batch', formData);
  },

  getProfiles() { return apiClient.get('/imports/profiles'); },
  deleteProfile(id) { return apiClient.delete(`/imports/profiles/${id}`); },

  getRuleSuggestions() { return apiClient.get('/imports/rule-suggestions'); },

  getQuarantine(filters = {}) {
    return apiClient.get('/imports/quarantine', typeof filters === 'object' ? filters : { accountId: filters });
  },

  getQuarantineCount() {
    return apiClient.get('/imports/quarantine/count');
  },

  resolveItem(id, payload) {
    return apiClient.post(`/imports/quarantine/${id}/resolve`, payload, { idempotencyKey: true });
  },

  bulkResolve(ids, action) {
    return apiClient.post('/imports/quarantine/bulk-resolve', { ids, action }, { idempotencyKey: true });
  },

  bulkUndo(batchId) {
    return apiClient.post('/imports/quarantine/bulk-undo', { batch_id: batchId }, { idempotencyKey: true });
  }
};