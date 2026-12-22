// Imports
import { apiClient, fetchWithReauth, newIdempotencyKey } from './apiClient.js';
import { localTodayISO } from '../utils/localDate.js';
import { t } from '../i18n/index.js';
import { apiUrl } from './runtimeConfig.js';

// --- Public API ---
export const vaultService = {
  status: () => apiClient.get('/vault/status'),
  prepare: () => apiClient.post('/vault/prepare', {}, { idempotencyKey: true }),
  enable: (payload) => apiClient.post('/vault/enable', payload, { idempotencyKey: true }),
  unlock: (payload) => apiClient.post('/vault/unlock', payload, { idempotencyKey: true }),
  lock: () => apiClient.post('/vault/lock', {}, { idempotencyKey: true }),
  disable: (payload) => apiClient.post('/vault/disable', payload, { idempotencyKey: true }),
  changePassphrase: (payload) => apiClient.post('/vault/change-passphrase', payload, { idempotencyKey: true }),
  deletePreVaultBackup: (payload) => apiClient.post('/vault/delete-pre-vault-backup', payload, { idempotencyKey: true }),
  async exportPlain(payload) {
    const response = await fetchWithReauth(apiUrl('/vault/export-plain'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': newIdempotencyKey() },
      body: JSON.stringify(payload)
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error ? t(data.error) : t('Falha ao exportar a base de dados.'));
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `financas-export-${localTodayISO()}.sqlite`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }
};
