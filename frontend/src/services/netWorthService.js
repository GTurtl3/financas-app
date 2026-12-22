import { apiClient } from './apiClient.js';
export const netWorthService = {
  summary() { return apiClient.get('/net-worth/summary'); },
  createItem(payload) { return apiClient.post('/net-worth/items', payload, { idempotencyKey: true }); },
  updateItem(id, payload) { return apiClient.put(`/net-worth/items/${id}`, payload); },
  deleteItem(id) { return apiClient.delete(`/net-worth/items/${id}`); },
  snapshots() { return apiClient.get('/net-worth/snapshots'); },
  createSnapshot() { return apiClient.post('/net-worth/snapshots', {}, { idempotencyKey: true }); }
};
