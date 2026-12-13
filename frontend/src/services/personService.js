// Imports
import { apiClient } from './apiClient.js';

// Main Logic
export const personService = {
  getAll() {
    return apiClient.get('/people');
  },
  getOne(id) {
    return apiClient.get(`/people/${id}`);
  },
  discover() {
    return apiClient.get('/people/discover');
  },
  bulkCreate(items) {
    return apiClient.post('/people/bulk', { items });
  },
  getLinkableTransactions(personId, search = '') {
    return apiClient.get(`/people/${personId}/linkable-transactions`, { search });
  },
  linkTransactions(personId, transactionIds) {
    return apiClient.post(`/people/${personId}/link-transactions`, { transactionIds });
  },
  create(payload) {
    return apiClient.post('/people', payload);
  },
  update(id, payload) {
    return apiClient.put(`/people/${id}`, payload);
  },
  remove(id) {
    return apiClient.delete(`/people/${id}`);
  }
};