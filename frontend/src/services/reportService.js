import { apiClient } from './apiClient.js';
import { apiUrl } from './runtimeConfig.js';
export const reportService = {
  monthly(year, month) { return apiClient.get('/reports/monthly', { year, month }); },
  annual(year) { return apiClient.get('/reports/annual', { year }); },
  irs(year) { return apiClient.get('/reports/irs', { year }); },
  subscriptionsCost() { return apiClient.get('/reports/subscriptions-cost'); },
  compound(payload) { return apiClient.post('/reports/simulators/compound', payload); },
  exportCsvUrl(year, month) {
    const params = new URLSearchParams({ year: String(year) });
    if (month) params.set('month', String(month));
    return apiUrl(`/reports/export.csv?${params.toString()}`);
  }
};
