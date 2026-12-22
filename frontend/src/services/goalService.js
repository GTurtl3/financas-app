import { apiClient } from './apiClient.js';
export const goalService = {
  list() { return apiClient.get('/goals'); },
  create(payload) { return apiClient.post('/goals', payload, { idempotencyKey: true }); },
  update(id, payload) { return apiClient.put(`/goals/${id}`, payload); },
  delete(id) { return apiClient.delete(`/goals/${id}`); },
  addContribution(id, payload) { return apiClient.post(`/goals/${id}/contributions`, payload, { idempotencyKey: true }); },
  deleteContribution(id) { return apiClient.delete(`/goals/contributions/${id}`); }
};
