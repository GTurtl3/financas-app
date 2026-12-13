// Imports
import { apiClient } from './apiClient.js';

// Main Logic
export const automationService = {
  autoOrganize() {
    return apiClient.post('/automation/auto-organize', {});
  }
};