import { apiClient } from './apiClient.js';

export const insightsService = {
  getInsights() { return apiClient.get('/insights'); },
  getAnnual(year) { return apiClient.get('/insights/annual', { year }); },
  annualCsvUrl(year) { return `/api/insights/annual.csv?year=${year}`; }
};
