// Imports
import { apiClient } from './apiClient.js';

// Main Logic
export const automationService = {
  autoOrganize() { return apiClient.post('/automation/auto-organize', {}, { idempotencyKey: true }); },
  runSafeAutomation(payload) { return apiClient.post('/automation/run-safe', payload, { idempotencyKey: true }); },
  runCalibrated(payload) { return apiClient.post('/automation/run', payload, { idempotencyKey: true }); },
  getExceptions(cursor, limit = 200) { return apiClient.get('/automation/exceptions', { ...(cursor ? { cursor } : {}), limit }); },
  batchReview(payload) { return apiClient.post('/automation/batch-review', payload, { idempotencyKey: true }); },
  groupsBulk(payload) { return apiClient.post('/automation/groups-bulk', payload, { idempotencyKey: true }); },
  groupDecision(payload) { return apiClient.post('/automation/group-decision', payload, { idempotencyKey: true }); },
  getBacktest() { return apiClient.get('/automation/backtest'); },
  getAutomationMetrics() { return apiClient.get('/automation/metrics'); },
  learningExport(payload = {}) { return apiClient.post('/automation/learning-export', payload); },
  undoAutomationRun(runId) { return apiClient.post(`/automation/runs/${runId}/undo`, {}, { idempotencyKey: true }); },
  getSuggestions() { return apiClient.get('/automation/suggestions'); },
  getTriage() { return apiClient.get('/automation/triage'); },
  previewClassifyGroup(payload) { return apiClient.post('/automation/triage/classify-preview', payload); },
  classifyGroup(payload) { return apiClient.post('/automation/triage/classify-group', payload, { idempotencyKey: true }); },
  applySuggestions(payload) { return apiClient.post('/automation/apply', payload, { idempotencyKey: true }); },
  undoBatch(batchId, force = false) { return apiClient.post(`/automation/undo/${batchId}`, { force }, { idempotencyKey: true }); },
  dismissDuplicate(transactionIds) { return apiClient.post('/automation/duplicates/dismiss', { transaction_ids: transactionIds }, { idempotencyKey: true }); },
  dismissDuplicates(pairs) { return apiClient.post('/automation/duplicates/dismiss', { pairs }, { idempotencyKey: true }); },
  resolveDuplicates(items) { return apiClient.post('/automation/duplicates/resolve', { items }, { idempotencyKey: true }); },
  undoDuplicateAction(batchId) { return apiClient.post(`/automation/duplicates/undo/${batchId}`, {}, { idempotencyKey: true }); },
  dismissRecurring(keyword) { return apiClient.post('/automation/recurring-candidates/dismiss', { keyword }, { idempotencyKey: true }); },
  createRecurringCandidate(keyword) { return apiClient.post('/automation/recurring-candidates/create', { keyword }, { idempotencyKey: true }); },
  getCleanupReport() { return apiClient.get('/automation/cleanup-report'); },
  mergeAccounts(payload) { return apiClient.post('/automation/accounts/merge', payload, { idempotencyKey: true }); },
  mergePeople(payload) { return apiClient.post('/automation/people/merge', payload, { idempotencyKey: true }); },
  mergeCategories(payload) { return apiClient.post('/automation/categories/merge', payload, { idempotencyKey: true }); },
  mergeTags(payload) { return apiClient.post('/automation/tags/merge', payload, { idempotencyKey: true }); },
  cleanupRules(payload) { return apiClient.post('/automation/rules/cleanup', payload, { idempotencyKey: true }); },
  resolveExactDuplicates(payload) { return apiClient.post('/automation/duplicates/exact-resolve', payload, { idempotencyKey: true }); },
  previewCompanyLookup(payload) { return apiClient.post('/automation/company-lookup/preview', payload); },
  confirmCompanyLookup(payload) { return apiClient.post('/automation/company-lookup/confirm', payload, { idempotencyKey: true }); },
  undoCleanupAction(batchId) { return apiClient.post(`/automation/cleanup/undo/${batchId}`, {}, { idempotencyKey: true }); }
};
