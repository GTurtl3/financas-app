// Upload múltiplo / lote (ADR 006): extraído de importService.js sem
// mudança de comportamento. Dependências injetadas para não criar ciclo
// de imports; API pública inalterada.

// Imports
import { getDatabase } from '../../db/database.js';
import * as accountRepo from '../../repositories/accountRepository.js';
import { autoOrganize } from '../automationService.js';
import { runSafeAutomation } from '../organizationService.js';
import { createHttpError } from '../../utils/validation.js';
import { validateUploadBatch } from '../../utils/importSecurity.js';

export function createImportBatch({ previewStatementFileAsync, importStatementFileAsync }) {
  async function previewBatchAsync({ files, mapping = null, profileId = null, accountId = null }) {
    validateUploadBatch(files.map((f) => ({ buffer: f.fileBuffer })));
    const results = [];
    for (const file of files) {
      try {
        const preview = await previewStatementFileAsync({
          fileBuffer: file.fileBuffer, originalName: file.originalName, mapping, profileId, accountId
        });
        results.push({ filename: file.originalName, ok: true, preview });
      } catch (error) {
        results.push({ filename: file.originalName, ok: false, error: error.message });
      }
    }
    return { files: results, total_files: results.length, ok_files: results.filter((r) => r.ok).length };
  }

  function resolveOrCreateDetectedAccount(detected) {
    if (!detected?.suggested_name) {
      throw createHttpError(400, 'Não foi possível detetar a conta a partir do ficheiro. Escolhe uma conta existente.');
    }
    const db = getDatabase();
    const existing = db.prepare('SELECT * FROM accounts WHERE name = ?').get(detected.suggested_name);
    if (existing) return existing.id;
    const created = accountRepo.create({
      name: detected.suggested_name,
      type: detected.parser_type === 'REVOLUT' ? 'REVOLUT' : 'BANK',
      parser_type: detected.parser_type || 'GENERIC',
      initial_balance: 0,
      currency: detected.currency || 'EUR'
    });
    return created.id;
  }

  async function importBatchAsync({
    accountId = null, files, mapping = null, profileId = null, createDetectedAccount = false
  }) {
    validateUploadBatch(files.map((f) => ({ buffer: f.fileBuffer })));
    const results = [];
    // Sequencial de propósito: anti-duplicados entre ficheiros do lote usa
    // a BD/quarentena já atualizadas pelo ficheiro anterior. A conta resolve-se
    // POR FICHEIRO: reutilizar a do 1.º metia extratos de outro banco na mesma
    // conta. Só uma conta explícita (accountId) vale para o lote todo.
    for (const file of files) {
      try {
        let resolvedAccountId = accountId;
        if (!resolvedAccountId && createDetectedAccount) {
          const preview = await previewStatementFileAsync({
            fileBuffer: file.fileBuffer, originalName: file.originalName, mapping, profileId
          });
          resolvedAccountId = resolveOrCreateDetectedAccount(preview.detectedAccount);
        }
        if (!resolvedAccountId) throw createHttpError(400, 'Escolhe uma conta ou confirma a criação da conta detetada.');
        const summary = await importStatementFileAsync({
          accountId: resolvedAccountId, fileBuffer: file.fileBuffer,
          originalName: file.originalName, mapping, profileId, deferAutomation: true
        });
        results.push({ filename: file.originalName, ok: true, account_id: resolvedAccountId, summary });
      } catch (error) {
        results.push({ filename: file.originalName, ok: false, error: error.message });
      }
    }
    const usedAccountIds = [...new Set(results.filter((r) => r.ok).map((r) => r.account_id))];
    const totals = { importedCount: 0, quarantinedCount: 0, skippedAlreadyInQuarantine: 0, ignoredLinesInFile: 0, totalParsed: 0 };
    for (const result of results.filter((r) => r.ok)) {
      for (const key of Object.keys(totals)) totals[key] += result.summary[key] || 0;
    }
    let automation = null;
    let automationWarning = null;
    if (results.some((r) => r.ok)) {
      try {
        automation = { ...autoOrganize(), safe: runSafeAutomation({ learn: false }) };
      } catch (error) {
        automationWarning = `Organização automática não concluída: ${error.message}`;
      }
    }
    return { files: results, total_files: results.length, ok_files: results.filter((r) => r.ok).length,
      account_id: usedAccountIds.length === 1 ? usedAccountIds[0] : null,
      account_ids: usedAccountIds, automation, automation_warning: automationWarning, ...totals };
  }

  return { previewBatchAsync, importBatchAsync };
}
