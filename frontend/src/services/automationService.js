// Imports
import { apiClient } from './apiClient.js';

// Main Logic
export const automationService = {
  autoOrganize() { return apiClient.post('/automation/auto-organize', {}); },
  getSuggestions() { return apiClient.get('/automation/suggestions'); },
  applySuggestions(payload) { return apiClient.post('/automation/apply', payload); },
  undoBatch(batchId) { return apiClient.post(`/automation/undo/${batchId}`, {}); },
  dismissDuplicate(transactionIds) { return apiClient.post('/automation/duplicates/dismiss', { transaction_ids: transactionIds }); },
  resolveDuplicates(items) { return apiClient.post('/automation/duplicates/resolve', { items }); },
  undoDuplicateAction(batchId) { return apiClient.post(`/automation/duplicates/undo/${batchId}`, {}); },
  dismissRecurring(keyword) { return apiClient.post('/automation/recurring-candidates/dismiss', { keyword }); },
  createRecurringCandidate(keyword) { return apiClient.post('/automation/recurring-candidates/create', { keyword }); }
};
