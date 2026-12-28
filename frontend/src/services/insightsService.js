import { apiClient, downloadApiFile } from './apiClient.js';

export const insightsService = {
  getInsights() { return apiClient.get('/insights'); },
  getAnnual(year) { return apiClient.get('/insights/annual', { year }); },
  exportAnnualCsv(year) { return downloadApiFile(`/insights/annual.csv?year=${year}`, `insights-${year}.csv`); }
};
