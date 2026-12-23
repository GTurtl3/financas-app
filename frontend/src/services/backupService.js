import { t } from '../i18n/index.js';
import { localTodayISO } from '../utils/localDate.js';
import { apiClient, fetchWithReauth } from './apiClient.js';
import { apiUrl } from './runtimeConfig.js';

// Helper Methods
function extractFilenameFromHeader(headerValue) {
  if (!headerValue) return null;
  const match = headerValue.match(/filename="?([^";]+)"?/i);
  return match ? match[1] : null;
}

function triggerBrowserDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

// Main Logic
export const backupService = {
  async downloadSqliteBackup(passphrase = '') {
    const response = await fetchWithReauth(apiUrl('/backup/download'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(passphrase ? { passphrase } : {})
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error ? t(data.error) : t('Falha ao gerar o backup da base de dados.'));
    }

    const blob = await response.blob();
    const headerName = extractFilenameFromHeader(response.headers.get('Content-Disposition'));
    const fallbackName = t("financas-backup-{0}.sqlite", [localTodayISO()]);
    triggerBrowserDownload(blob, headerName || fallbackName);

    return headerName || fallbackName;
  },
  getSettings() { return apiClient.get('/backup/settings'); },
  getSecurityStatus() { return apiClient.get('/security/status'); },
  getAnonymizedDiagnostic() { return apiClient.get('/security/diagnostic'); },
  deleteDatabase(payload) { return apiClient.post('/security/delete-database', payload, { idempotencyKey: true }); },
  updateSettings(payload) { return apiClient.put('/backup/settings', payload); },
  runNow() { return apiClient.post('/backup/run-now', {}, { idempotencyKey: true }); },
  restore(file, passphrase) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('confirm', 'RESTAURAR');
    if (passphrase) formData.append('passphrase', passphrase);
    return apiClient.uploadFormData('/backup/restore', formData, { idempotencyKey: true });
  },
  async downloadRecoveryKit() {
    const response = await fetchWithReauth(apiUrl('/backup/recovery-kit'));
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error ? t(data.error) : t('Falha ao gerar o Kit de Recuperação.'));
    }
    triggerBrowserDownload(await response.blob(), 'financas-kit-recuperacao.json');
  },
  importRecoveryKit(kit) { return apiClient.post('/backup/recovery-kit/import', { kit, confirm: 'IMPORTAR' }, { idempotencyKey: true }); },
  getAudit() { return apiClient.get('/audit', { limit: 30 }); },
  undoAudit(id, force = false) { return apiClient.post(`/audit/${id}/undo`, { force }, { idempotencyKey: true }); }
};