// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkUploadFiles,
  failedFilesCsv,
  normalizeUploadFileResults,
  processUploadQueue,
  summarizeUploadResults,
  uploadSummaryTone
} from '../../frontend/src/utils/uploadQueue.js';

function fakeFiles(count, size = 1024) {
  return Array.from({ length: count }, (_, index) => ({
    name: `extrato-${index + 1}.pdf`,
    size,
    lastModified: index
  }));
}

test('fila de upload: 104 ficheiros em lotes de 10 sem perder nenhum', async () => {
  const files = fakeFiles(104);
  const chunks = chunkUploadFiles(files);
  assert.equal(chunks.length, 11);
  assert.deepEqual(chunks.map((chunk) => chunk.length), [10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 4]);

  const progress = [];
  const result = await processUploadQueue(files, async (chunk) => ({
    files: chunk.map((file) => ({
      filename: file.name,
      ok: true,
      summary: { importedCount: 1, quarantinedCount: 0, skippedAlreadyInQuarantine: 0, ignoredLinesInFile: 0, totalParsed: 1 }
    }))
  }), { onProgress: (state) => progress.push({ ...state }) });

  assert.equal(result.completedFiles.length, 104);
  assert.equal(result.failedFiles.length, 0);
  assert.equal(result.summary.importedCount, 104);
  assert.equal(progress.at(-1).completed, 104);
  assert.equal(progress.at(-1).total, 104);
});

test('fila de upload: respeita também o limite de bytes por pedido', () => {
  const files = fakeFiles(6, 5 * 1024 * 1024);
  const chunks = chunkUploadFiles(files);
  assert.deepEqual(chunks.map((chunk) => chunk.length), [5, 1]);
});

test('fila de upload: concluídos saem, falhados ficam para retry', async () => {
  const files = fakeFiles(12);
  let attempt = 0;
  const sendChunk = async (chunk) => {
    attempt += 1;
    if (attempt === 1) throw new Error('falha temporária');
    return {
      files: chunk.map((file, index) => index === 0
        ? { filename: file.name, ok: false, error: 'saldo não confere' }
        : { filename: file.name, ok: true, summary: { importedCount: 2, totalParsed: 2 } })
    };
  };

  const first = await processUploadQueue(files, sendChunk);
  assert.equal(first.completedFiles.length, 1);
  assert.equal(first.failedFiles.length, 11);
  assert.equal(first.failures.length, 11);

  const retry = await processUploadQueue(first.failedFiles, async (chunk) => ({
    files: chunk.map((file) => ({ filename: file.name, ok: true, summary: { importedCount: 1, totalParsed: 1 } }))
  }));
  assert.equal(retry.completedFiles.length, 11);
  assert.equal(retry.failedFiles.length, 0);
});

test('fila de upload: resumo agrega preview e importação', () => {
  const summary = summarizeUploadResults([
    { filename: 'a.pdf', ok: true, preview: { totalMovements: 3 } },
    { filename: 'b.pdf', ok: false, error: 'erro' },
    { filename: 'c.pdf', ok: true, summary: { importedCount: 2, quarantinedCount: 1, totalParsed: 3 } }
  ]);
  assert.equal(summary.total_files, 3);
  assert.equal(summary.ok_files, 2);
  assert.equal(summary.failed_files, 1);
  assert.equal(summary.totalMovements, 3);
  assert.equal(summary.importedCount, 2);
});

test('resultados por ficheiro: preview e importação ficam claros e exportáveis', () => {
  const preview = normalizeUploadFileResults([
    { filename: 'ok.pdf', ok: true, preview: { totalMovements: 2238 } },
    { filename: 'descarga.pdf', ok: false, error: 'PDF não reconhecido' }
  ], 'preview');
  assert.deepEqual(preview.map(({ filename, ok, phase, movements }) => ({ filename, ok, phase, movements })), [
    { filename: 'ok.pdf', ok: true, phase: 'preview', movements: 2238 },
    { filename: 'descarga.pdf', ok: false, phase: 'preview', movements: 0 }
  ]);

  const imported = normalizeUploadFileResults([
    { filename: 'ok.pdf', ok: true, summary: { importedCount: 10, quarantinedCount: 2, skippedAlreadyInQuarantine: 1, ignoredLinesInFile: 3, totalParsed: 16 } },
    { filename: '=formula.csv', ok: false, error: 'erro "grave"' }
  ], 'import');
  assert.equal(imported[0].importedCount, 10);
  assert.equal(imported[0].quarantinedCount, 2);
  const csv = failedFilesCsv(imported);
  assert.match(csv, /"filename";"phase";"error"/);
  assert.match(csv, /"'=formula\.csv";"import";"erro ""grave"""/);
  assert.doesNotMatch(csv, /ok\.pdf/);
});

test('resumo de importação: falha total não é sucesso e parcial é aviso', () => {
  assert.equal(uploadSummaryTone({ ok_files: 0, failed_files: 2 }), 'error');
  assert.equal(uploadSummaryTone({ ok_files: 1, failed_files: 1 }), 'warning');
  assert.equal(uploadSummaryTone({ ok_files: 2, failed_files: 0 }), 'success');
});
