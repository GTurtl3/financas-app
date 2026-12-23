// Imports
import { apiClient } from './apiClient.js';
import { setSessionToken } from './runtimeConfig.js';

// --- Public API ---
export const authService = {
  status: () => apiClient.get('/auth/status'),
  pair: async (code) => { const result = await apiClient.post('/auth/pair', { code }); if (result.session_token) setSessionToken(result.session_token); return result; },
  pairingCode: () => apiClient.post('/auth/pairing-code', {}),
  sessions: () => apiClient.get('/auth/sessions'),
  revokeSession: (id) => apiClient.delete(`/auth/sessions/${id}`),
  logout: async () => { try { return await apiClient.post('/auth/logout', {}); } finally { setSessionToken(''); } },
  activity: () => apiClient.post('/auth/activity', {}),
  lock: () => apiClient.post('/auth/lock', {}),
  unlock: (pin) => apiClient.post('/auth/unlock', { pin }),
  reauthenticate: (pin) => apiClient.post('/auth/reauthenticate', { pin }),
  setPin: (pin, autoLockMinutes) => apiClient.post('/auth/pin', { pin, auto_lock_minutes: autoLockMinutes }),
  removePin: () => apiClient.delete('/auth/pin'),
  apiTokens: () => apiClient.get('/auth/api-tokens'),
  createApiToken: (body) => apiClient.post('/auth/api-tokens', body),
  revokeApiToken: (id) => apiClient.delete(`/auth/api-tokens/${id}`)
};
