import { apiClient } from './apiClient.js';
export const loanService = {
  list() { return apiClient.get('/loans'); },
  create(payload) { return apiClient.post('/loans', payload, { idempotencyKey: true }); },
  update(id, payload) { return apiClient.put(`/loans/${id}`, payload); },
  delete(id) { return apiClient.delete(`/loans/${id}`); },
  addPayment(id, payload) { return apiClient.post(`/loans/${id}/payments`, payload, { idempotencyKey: true }); }
};
