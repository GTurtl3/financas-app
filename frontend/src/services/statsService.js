// Imports
import { apiClient } from './apiClient.js';

// Main Logic
export const statsService = {
  getDashboard(month) {
    return apiClient.get('/stats/dashboard', { month });
  },

  getOverview(filters) {
    return apiClient.get('/stats/overview', filters);
  },
  getPeriods(filters) {
      return apiClient.get('/stats/periods', filters);
    }
};
