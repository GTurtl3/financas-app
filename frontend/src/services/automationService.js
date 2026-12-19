// Imports
import { apiClient } from './apiClient.js';

// Main Logic
export const automationService = {
  autoOrganize() { return apiClient.post('/automation/auto-organize', {}); },
  getSuggestions() { return apiClient.get('/automation/suggestions'); },
  applySuggestions(payload) { return apiClient.post('/automation/apply', payload); },
  undoBatch(batchId) { return apiClient.post(`/automation/undo/${batchId}`, {}); }
};
