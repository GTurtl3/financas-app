// Imports
import { getDatabase } from '../../db/database.js';
import * as transactionRepo from '../../repositories/transactionRepository.js';
import * as quarantineRepo from '../../repositories/quarantineRepository.js';
import { buildExternalHash, normalizeText } from '../../utils/numberAndDate.js';
import { createHttpError, isPlainObject, requireEnum, requireNonEmptyString } from '../../utils/validation.js';
import { analyzeStatement, previewFromAnalysis, BUILTIN_PROFILES } from '../../utils/universalImport.js';
import { analyzeStatementInWorker } from '../../utils/parseInWorker.js';
import { validateUploadBatch } from '../../utils/importSecurity.js';

// Perfis de importação e pré-visualização de extratos (extraído de
// importService, ADR 006 — parsing vs. persistência): só leitura,
// nunca grava movimentos; as dependências do serviço pai entram por
// injeção para não criar ciclo de imports. Mesma API pública.
export function createImportPreview({ orderMovementsChronologically, getNextOccurrenceIndex, findSmartSimilar }) {
  function listImportProfiles() {
    const db = getDatabase();
    const saved = db.prepare('SELECT * FROM import_profiles ORDER BY name').all()
      .map((row) => ({ ...row, builtin: false, mapping: JSON.parse(row.mapping || '{}') }));
    return [...BUILTIN_PROFILES, ...saved];
  }

  const PROFILE_FORMATS = ['delimited', 'tsv', 'excel', 'ofx', 'qif', 'mt940', 'pdf'];
  const MAPPING_HEADER_KEYS = ['dateHeader', 'descriptionHeader', 'amountHeader', 'balanceHeader', 'debitHeader', 'creditHeader', 'currencyHeader'];
  const MAPPING_INDEX_KEYS = ['date', 'description', 'amount', 'balance', 'debit', 'credit', 'currency', 'headerRow'];

  function validateImportMapping(mapping) {
    if (mapping === null || mapping === undefined) return {};
    if (!isPlainObject(mapping)) throw createHttpError(400, 'mapping tem de ser um objeto.');
    const clean = {};
    for (const [key, value] of Object.entries(mapping)) {
      if (value === null || value === undefined) continue;
      if (MAPPING_HEADER_KEYS.includes(key)) {
        if (typeof value !== 'string' || value.length > 200) {
          throw createHttpError(400, `mapping.${key} inválido.`);
        }
        clean[key] = value;
      } else if (MAPPING_INDEX_KEYS.includes(key)) {
        if (!Number.isInteger(value) || value < 0 || value > 100) {
          throw createHttpError(400, `mapping.${key} inválido.`);
        }
        clean[key] = value;
      } else if (key === 'dateFormat') {
        clean[key] = requireEnum(value, ['DMY', 'MDY', 'YMD'], 'mapping.dateFormat');
      } else if (key === 'decimalSeparator') {
        clean[key] = requireEnum(value, [',', '.'], 'mapping.decimalSeparator');
      } else if (key === 'invertSign') {
        if (typeof value !== 'boolean') throw createHttpError(400, 'mapping.invertSign inválido.');
        clean[key] = value;
      } else {
        throw createHttpError(400, `mapping.${key} não é suportado.`);
      }
    }
    return clean;
  }

  function saveImportProfile(payload = {}) {
    if (!isPlainObject(payload)) throw createHttpError(400, 'Perfil de importação inválido.');
    const { name, format = 'delimited', mapping = {} } = payload;
    const db = getDatabase();
    const validName = requireNonEmptyString(name, 'name');
    if (validName.length > 120) throw createHttpError(400, 'name é demasiado longo.');
    const validFormat = requireEnum(format, PROFILE_FORMATS, 'format');
    const validMapping = validateImportMapping(mapping);
    db.prepare(`INSERT INTO import_profiles (name, format, mapping) VALUES (?, ?, ?)
      ON CONFLICT(name) DO UPDATE SET format = excluded.format, mapping = excluded.mapping`)
      .run(validName, validFormat, JSON.stringify(validMapping));
    return listImportProfiles().find((profile) => profile.name === validName);
  }

  function deleteImportProfile(id) {
    const db = getDatabase();
    const result = db.prepare('DELETE FROM import_profiles WHERE id = ?').run(Number(id));
    if (result.changes === 0) throw createHttpError(404, 'Perfil de importação não encontrado.');
    return { deleted: true };
  }

  function resolveProfileMapping(profileId) {
    if (!profileId) return null;
    const profile = listImportProfiles().find((p) => String(p.id) === String(profileId));
    if (!profile) throw createHttpError(404, 'Perfil de importação não encontrado.');
    return profile.mapping || {};
  }

  // Resumo de confirmação pré-importação: conta, período, totais, saldos,
  // duplicados estimados e avisos. Só leitura — nunca grava nada.
  function summarizePreview(analysis, accountId = null) {
    const movements = orderMovementsChronologically(analysis.movements || []);
    const totalIn = movements.filter((m) => m.amount > 0).reduce((s, m) => s + m.amount, 0);
    const totalOut = movements.filter((m) => m.amount < 0).reduce((s, m) => s + m.amount, 0);
    const withBalance = movements.filter((m) => m.balance !== null && m.balance !== undefined);
    const opening = analysis.balanceValidation?.initial_balance
      ?? (withBalance.length ? withBalance[0].balance - withBalance[0].amount : null);
    const closing = analysis.balanceValidation?.final_balance
      ?? analysis.statementBalance
      ?? (withBalance.length ? withBalance.at(-1).balance : null);

    const db = getDatabase();
    const accounts = db.prepare('SELECT id, name, parser_type, currency FROM accounts WHERE is_active = 1').all();
    const detected = analysis.detectedAccount || null;
    let similarAccounts = [];
    let existingDetected = null;
    if (detected?.suggested_name) {
      existingDetected = accounts.find((a) => a.name === detected.suggested_name) || null;
      const bankKey = normalizeText(detected.bank || detected.suggested_name).split(' ')[0];
      similarAccounts = accounts.filter((a) => a.id !== existingDetected?.id
        && bankKey && normalizeText(a.name).includes(bankKey))
        .map((a) => ({ id: a.id, name: a.name }));
    }
    const targetId = Number(accountId) || existingDetected?.id || null;
    const target = accounts.find((a) => a.id === targetId) || null;

    let duplicatesEstimate = null;
    let periodOverlap = 0;
    if (targetId && movements.length) {
      const maxExistingId = transactionRepo.getMaxTransactionId();
      const occurrenceMap = new Map();
      let exact = 0; let similar = 0; let known = 0;
      for (const movement of movements) {
        const occurrenceIndex = getNextOccurrenceIndex(occurrenceMap, movement);
        const hash = buildExternalHash({
          accountId: targetId, date: movement.date, amount: movement.amount,
          description: movement.description, balance: movement.balance,
          timestamp: movement.timestamp, occurrenceIndex
        });
        if (quarantineRepo.findByHashInPendingOrIgnored(hash)) known += 1;
        else if (transactionRepo.findByExternalHash(targetId, hash)) exact += 1;
        else if (findSmartSimilar(movement, targetId, maxExistingId)) similar += 1;
      }
      duplicatesEstimate = { exact, similar, already_known: known, quarantine_estimate: exact + similar };
      periodOverlap = db.prepare(`SELECT COUNT(*) AS n FROM transactions
        WHERE account_id = ? AND date BETWEEN ? AND ?`)
        .get(targetId, movements[0].date, movements.at(-1).date).n;
    }

    const warnings = [];
    if (detected && !existingDetected) warnings.push('NEW_ACCOUNT');
    if (similarAccounts.length) warnings.push('SIMILAR_ACCOUNT');
    if (duplicatesEstimate?.quarantine_estimate > 0) warnings.push('DUPLICATES_LIKELY');
    if (periodOverlap > 0) warnings.push('PERIOD_OVERLAP');
    if (analysis.balanceValidation && !analysis.balanceValidation.ok) warnings.push('BALANCE_MISMATCH');
    if (!detected && !target) warnings.push('NO_ACCOUNT_DETECTED');

    return {
      summary: {
        movements: movements.length,
        total_in: totalIn, total_out: totalOut, net: totalIn + totalOut,
        date_start: analysis.statementPeriod?.start || movements[0]?.date || null,
        date_end: analysis.statementPeriod?.end || movements.at(-1)?.date || null,
        opening_balance: opening, closing_balance: closing,
        duplicates_estimate: duplicatesEstimate,
        period_overlap_existing: periodOverlap,
        warnings
      },
      account_check: {
        detected: detected ? { ...detected, existing_account_id: existingDetected?.id || null, is_new: !existingDetected } : null,
        similar_accounts: similarAccounts,
        target_account: target ? { id: target.id, name: target.name } : null
      },
      samples: {
        first: movements.slice(0, 3).map((m) => ({ date: m.date, description: m.description, amount: m.amount })),
        last: movements.slice(-3).map((m) => ({ date: m.date, description: m.description, amount: m.amount }))
      }
    };
  }

  function previewStatementFile({ fileBuffer, originalName, mapping = null, profileId = null, accountId = null }) {
    const effectiveMapping = mapping || resolveProfileMapping(profileId) || {};
    const analysis = analyzeStatement(fileBuffer, originalName, effectiveMapping);
    return { ...previewFromAnalysis(analysis), ...summarizePreview(analysis, accountId) };
  }

  async function previewStatementFileAsync({ fileBuffer, originalName, mapping = null, profileId = null, accountId = null }) {
    validateUploadBatch([{ buffer: fileBuffer }]);
    const effectiveMapping = mapping || resolveProfileMapping(profileId) || {};
    const analysis = await analyzeStatementInWorker(fileBuffer, originalName, effectiveMapping);
    return { ...previewFromAnalysis(analysis), ...summarizePreview(analysis, accountId) };
  }

  return {
    listImportProfiles, saveImportProfile, deleteImportProfile,
    resolveProfileMapping, summarizePreview,
    previewStatementFile, previewStatementFileAsync
  };
}
