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
  createRecurringCandidate(keyword) { return apiClient.post('/automation/recurring-candidates/create', { keyword }); },
  getCleanupReport() { return apiClient.get('/automation/cleanup-report'); },
  mergeAccounts(payload) { return apiClient.post('/automation/accounts/merge', payload); },
  mergePeople(payload) { return apiClient.post('/automation/people/merge', payload); },
  mergeCategories(payload) { return apiClient.post('/automation/categories/merge', payload); },
  mergeTags(payload) { return apiClient.post('/automation/tags/merge', payload); },
  cleanupRules(payload) { return apiClient.post('/automation/rules/cleanup', payload); },
  resolveExactDuplicates(payload) { return apiClient.post('/automation/duplicates/exact-resolve', payload); },
  undoCleanupAction(batchId) { return apiClient.post(`/automation/cleanup/undo/${batchId}`, {}); }
};
