import { apiClient } from './apiClient.js';
import { apiUrl } from './runtimeConfig.js';

export const insightsService = {
  getInsights() { return apiClient.get('/insights'); },
  getAnnual(year) { return apiClient.get('/insights/annual', { year }); },
  annualCsvUrl(year) { return apiUrl(`/insights/annual.csv?year=${year}`); }
};
