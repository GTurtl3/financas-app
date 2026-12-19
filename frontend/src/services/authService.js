// Imports
import { apiClient } from './apiClient.js';

// --- Public API ---
export const authService = {
  status: () => apiClient.get('/auth/status'),
  pair: (code) => apiClient.post('/auth/pair', { code }),
  pairingCode: () => apiClient.post('/auth/pairing-code', {}),
  sessions: () => apiClient.get('/auth/sessions'),
  revokeSession: (id) => apiClient.delete(`/auth/sessions/${id}`),
  logout: () => apiClient.post('/auth/logout', {}),
  lock: () => apiClient.post('/auth/lock', {}),
  unlock: (pin) => apiClient.post('/auth/unlock', { pin }),
  reauthenticate: (pin) => apiClient.post('/auth/reauthenticate', { pin }),
  setPin: (pin, autoLockMinutes) => apiClient.post('/auth/pin', { pin, auto_lock_minutes: autoLockMinutes }),
  removePin: () => apiClient.delete('/auth/pin')
};
