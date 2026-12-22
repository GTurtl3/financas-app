import { apiClient } from './apiClient.js';
export const investmentService = {
  list() { return apiClient.get('/investments'); },
  create(payload) { return apiClient.post('/investments', payload, { idempotencyKey: true }); },
  update(id, payload) { return apiClient.put(`/investments/${id}`, payload); },
  delete(id) { return apiClient.delete(`/investments/${id}`); },
  addDividend(id, payload) { return apiClient.post(`/investments/${id}/dividends`, payload, { idempotencyKey: true }); },
  importPrices(csv) { return apiClient.post('/investments/import-prices', { csv }, { idempotencyKey: true }); }
};
