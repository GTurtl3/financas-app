// Imports
import { apiClient } from './apiClient.js';
import { t } from '../i18n/index.js';

// --- Public API ---
export const vaultService = {
  status: () => apiClient.get('/vault/status'),
  prepare: () => apiClient.post('/vault/prepare', {}),
  enable: (payload) => apiClient.post('/vault/enable', payload),
  unlock: (payload) => apiClient.post('/vault/unlock', payload),
  lock: () => apiClient.post('/vault/lock', {}),
  disable: (payload) => apiClient.post('/vault/disable', payload),
  changePassphrase: (payload) => apiClient.post('/vault/change-passphrase', payload),
  deletePreVaultBackup: (payload) => apiClient.post('/vault/delete-pre-vault-backup', payload),
  async exportPlain(payload) {
    const response = await fetch('/api/vault/export-plain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
    link.download = `financas-export-${new Date().toISOString().slice(0, 10)}.sqlite`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }
};
