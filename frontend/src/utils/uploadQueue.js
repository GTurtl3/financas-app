// Fila de upload de extratos: a seleção pode ter centenas de ficheiros,
// mas cada pedido continua pequeno e dentro dos limites do servidor.

// Constants
export const UPLOAD_QUEUE_LIMITS = Object.freeze({
  maxSelectedFiles: 500,
  maxFileBytes: 5 * 1024 * 1024,
  maxSelectedBytes: 1024 * 1024 * 1024,
  maxFilesPerRequest: 10,
  maxBytesPerRequest: 25 * 1024 * 1024
});

const SUMMARY_KEYS = [
  'importedCount',
  'quarantinedCount',
  'skippedAlreadyInQuarantine',
  'ignoredLinesInFile',
  'totalParsed',
  'totalMovements'
];

// Helper Methods
export function fileIdentity(file) {
  return `${file?.name || ''}\u0000${file?.size || 0}\u0000${file?.lastModified || 0}`;
}

export function dedupeUploadFiles(files) {
  const seen = new Set();
  return [...(files || [])].filter((file) => {
    const identity = fileIdentity(file);
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
}

export function chunkUploadFiles(files, limits = UPLOAD_QUEUE_LIMITS) {
  const chunks = [];
  let current = [];
  let currentBytes = 0;

  for (const file of files || []) {
    const size = Number(file?.size) || 0;
    const wouldOverflow = current.length >= limits.maxFilesPerRequest
      || (current.length > 0 && currentBytes + size > limits.maxBytesPerRequest);
    if (wouldOverflow) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(file);
    currentBytes += size;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

export function summarizeUploadResults(results) {
  const summary = {
    files: results,
    total_files: results.length,
    ok_files: results.filter((result) => result.ok).length,
    failed_files: results.filter((result) => !result.ok).length
  };
  for (const key of SUMMARY_KEYS) summary[key] = 0;

  for (const result of results.filter((item) => item.ok)) {
    const values = result.summary || result.preview || {};
    for (const key of SUMMARY_KEYS) summary[key] += Number(values[key]) || 0;
  }
  return summary;
}

function resultsForChunk(chunk, response) {
  const byName = new Map();
  for (const result of response?.files || []) {
    const queue = byName.get(result.filename) || [];
    queue.push(result);
    byName.set(result.filename, queue);
  }
  return chunk.map((file) => byName.get(file.name)?.shift()
    || { filename: file.name, ok: false, error: 'Sem resposta do servidor para este ficheiro.' });
}

export function normalizeUploadFileResults(results, phase) {
  return [...(results || [])].map((result) => {
    const values = result.summary || result.preview || {};
    return {
      filename: result.filename || '',
      ok: Boolean(result.ok),
      phase,
      error: result.error || '',
      movements: Number(values.totalMovements ?? values.totalParsed) || 0,
      importedCount: Number(values.importedCount) || 0,
      quarantinedCount: Number(values.quarantinedCount) || 0,
      skippedAlreadyInQuarantine: Number(values.skippedAlreadyInQuarantine) || 0,
      ignoredLinesInFile: Number(values.ignoredLinesInFile) || 0,
      totalParsed: Number(values.totalParsed) || 0
    };
  });
}

function csvCell(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function failedFilesCsv(results) {
  const rows = [['filename', 'phase', 'error']];
  for (const result of results || []) {
    if (!result.ok) rows.push([result.filename, result.phase, result.error]);
  }
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(';')).join('\n')}\n`;
}

export function uploadSummaryTone(summary) {
  if (!summary?.ok_files && summary?.failed_files) return 'error';
  if (summary?.failed_files) return 'warning';
  return 'success';
}

// Main Logic
export async function processUploadQueue(files, sendChunk, { onProgress } = {}) {
  const queue = [...(files || [])];
  const chunks = chunkUploadFiles(queue);
  const completedFiles = [];
  const failedFiles = [];
  const results = [];
  let accountId = null;
  let processed = 0;

  const report = (state) => onProgress?.({
    total: queue.length,
    completed: processed,
    succeeded: completedFiles.length,
    failed: failedFiles.length,
    ...state
  });

  report({ phase: 'ready', chunk: 0, chunks: chunks.length });
  for (const [index, chunk] of chunks.entries()) {
    report({
      phase: 'processing',
      chunk: index + 1,
      chunks: chunks.length,
      currentFiles: chunk.map((file) => file.name)
    });
    try {
      const response = await sendChunk(chunk, { accountId, chunk: index + 1, chunks: chunks.length });
      if (response?.account_id) accountId = response.account_id;
      const chunkResults = resultsForChunk(chunk, response);
      chunk.forEach((file, fileIndex) => {
        const result = chunkResults[fileIndex];
        results.push(result);
        if (result.ok) completedFiles.push(file);
        else failedFiles.push(file);
      });
    } catch (error) {
      for (const file of chunk) {
        failedFiles.push(file);
        results.push({ filename: file.name, ok: false, error: error?.message || String(error) });
      }
    }
    processed += chunk.length;
    report({ phase: 'chunk-complete', chunk: index + 1, chunks: chunks.length, currentFiles: [] });
  }

  const summary = summarizeUploadResults(results);
  if (accountId) summary.account_id = accountId;
  report({ phase: 'complete', chunk: chunks.length, chunks: chunks.length, currentFiles: [] });
  return {
    completedFiles,
    failedFiles,
    failures: results.filter((result) => !result.ok),
    results,
    summary
  };
}
