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
    const response = await fetch('/api/backup/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(passphrase ? { passphrase } : {})
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || 'Falha ao gerar o backup da base de dados.');
    }

    const blob = await response.blob();
    const headerName = extractFilenameFromHeader(response.headers.get('Content-Disposition'));
    const fallbackName = `financas-backup-${new Date().toISOString().slice(0, 10)}.sqlite`;
    triggerBrowserDownload(blob, headerName || fallbackName);

    return headerName || fallbackName;
  }
};