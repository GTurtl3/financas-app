// Imports
import { getDatabase } from '../db/database.js';
import * as accountRepo from '../repositories/accountRepository.js';
import * as transactionRepo from '../repositories/transactionRepository.js';
import * as quarantineRepo from '../repositories/quarantineRepository.js';
import { matchRuleForMovement } from './ruleService.js';
import * as tagRepo from '../repositories/tagRepository.js';
import { autoOrganize, matchPortugueseEntitySpec, resolveSemanticCategoryId } from './automationService.js';
import { runSafeAutomation } from './organizationService.js';
import * as categoryRepo from '../repositories/categoryRepository.js';
import { readRowsFromBuffer } from '../utils/fileReader.js';
import { parseSantanderRows } from '../utils/parsers/santanderParser.js';
import { parseRevolutRows } from '../utils/parsers/revolutParser.js';
import { buildExternalHash, normalizeText } from '../utils/numberAndDate.js';
import { createHttpError } from '../utils/validation.js';
import { analyzeStatement } from '../utils/universalImport.js';
import { analyzeStatementInWorker, readRowsInWorker } from '../utils/parseInWorker.js';
import { validateMovements, validateUploadBatch } from '../utils/importSecurity.js';
import { createImportPreview } from './import/preview.js';
import { createImportQuarantine } from './import/quarantine.js';


// Helper Methods
function parseByAccountType(parserType, rawRows, accountCurrency = 'EUR') {
  if (parserType === 'SANTANDER') return parseSantanderRows(rawRows);
  if (parserType === 'REVOLUT') return parseRevolutRows(rawRows, accountCurrency);
  throw createHttpError(400, 'Esta conta está configurada como MANUAL e não suporta importação automática.');
}

// Categorização inicial: comerciantes/entidades PT conhecidos entram
// categorizados SÓ se a categoria já existir; nunca criar categorias na
// importação — sem correspondência fica NULL para rever.
let categoryLookupCache = null;
let categoryLookupDb = null;
function initialCategoryId(description, amount) {
  if (amount >= 0) return null;
  const spec = matchPortugueseEntitySpec(description);
  // Multipropósito (75) só sugere na triagem; importação não adivinha.
  if (!spec || spec.confidence < 92) return null;
  // Cache por instância da BD: após apagar/restaurar a BD, ids antigos
  // nunca são reutilizados.
  const db = getDatabase();
  const categoryCount = db.prepare('SELECT COUNT(*) AS n FROM categories').get().n;
  if (!categoryLookupCache || categoryLookupDb !== db
    || categoryLookupCache.size !== categoryCount) {
    categoryLookupDb = db;
    categoryLookupCache = categoryRepo.findAll();
  }
  return resolveSemanticCategoryId(spec.semanticKey, categoryLookupCache);
}

function resolveSuggestions(movement, accountId) {
  const ruleMatch = matchRuleForMovement(movement.description, accountId);
  const defaultType = movement.amount < 0 ? 'EXPENSE' : 'INCOME';

  const heuristicCategoryId = ruleMatch.category_id
    ? null : initialCategoryId(movement.description, movement.amount);
  return {
    category_id: ruleMatch.category_id || heuristicCategoryId,
    classification_source: ruleMatch.category_id ? 'rule'
      : (heuristicCategoryId ? 'import_heuristic' : 'unclassified'),
    person_id: ruleMatch.person_id,
    type: movement.suggestedTypeOverride || ruleMatch.auto_type || defaultType,
    tag_ids: ruleMatch.tag_ids
  };
}

function getNextOccurrenceIndex(occurrenceMap, movement) {
  const key = [
    movement.date,
    movement.amount,
    normalizeText(movement.description).toLowerCase(),
    movement.balance ?? '',
    normalizeText(movement.timestamp)
  ].join('|');

  const nextIndex = (occurrenceMap.get(key) || 0) + 1;
  occurrenceMap.set(key, nextIndex);
  return nextIndex;
}

function descriptionTokens(description) {
  return new Set(
    normalizeText(description).toLowerCase()
      .replace(/[^a-z0-9 ]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3)
  );
}

export function descriptionSimilarity(a, b) {
  const tokensA = descriptionTokens(a);
  const tokensB = descriptionTokens(b);
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  const intersection = [...tokensA].filter((t) => tokensB.has(t)).length;
  const union = new Set([...tokensA, ...tokensB]).size;
  return intersection / union;
}

// Duplicado provável: mesmo valor E descrição realmente semelhante.
// Mesma data sozinha não basta (duas compras iguais no mesmo dia são
// normais): exige semelhança >= 0.5 no mesmo dia e >= 0.8 em ±2 dias.
// Descrições sem tokens comparáveis (só números/símbolos) nunca quarentenam
// por semelhança — o hash exato trata dos duplicados verdadeiros.
export const QUARANTINE_SIMILARITY_SAME_DATE = 0.5;
export const QUARANTINE_SIMILARITY_NEAR_DATE = 0.8;

function findSmartSimilar(movement, accountId, maxExistingId) {
  const candidates = transactionRepo.findSimilarCandidates(
    accountId, movement.amount, movement.date, maxExistingId
  );
  let best = null;
  for (const candidate of candidates) {
    const similarity = descriptionSimilarity(movement.description, candidate.description);
    const sameDate = candidate.date === movement.date;
    const threshold = sameDate ? QUARANTINE_SIMILARITY_SAME_DATE : QUARANTINE_SIMILARITY_NEAR_DATE;
    if (similarity < threshold) continue;
    const score = similarity + (sameDate ? 0.5 : 0);
    if (!best || score > best.score) best = { candidate, score };
  }
  return best?.candidate || null;
}

// Extratos vêm ascendentes ou descendentes (mais recente primeiro). Ordenar
// só por data mantinha, no mesmo dia, a ordem do ficheiro: num extrato
// descendente o "último" saldo era o primeiro movimento desse dia, não o
// saldo de fecho. A cadeia de saldos (anterior + montante = saldo) decide a
// direção; sem saldos, decide a ordem das datas.
function balanceChainScore(list) {
  let score = 0;
  for (let i = 1; i < list.length; i += 1) {
    if (list[i - 1].balance !== null && list[i - 1].balance !== undefined
      && list[i].balance !== null && list[i].balance !== undefined
      && list[i - 1].balance + list[i].amount === list[i].balance) score += 1;
  }
  return score;
}

export function orderMovementsChronologically(movements) {
  const indexed = (movements || []).map((movement, index) => ({ movement, index }));
  if (indexed.length < 2) return indexed.map(({ movement }) => movement);
  const forward = balanceChainScore(movements);
  const reverse = balanceChainScore([...movements].reverse());
  const descending = reverse !== forward
    ? reverse > forward
    : movements[0].date > movements.at(-1).date;
  indexed.sort((a, b) => a.movement.date.localeCompare(b.movement.date) || a.index - b.index);
  const ordered = [];
  for (let i = 0; i < indexed.length;) {
    let j = i;
    while (j < indexed.length && indexed[j].movement.date === indexed[i].movement.date) j += 1;
    const group = indexed.slice(i, j).map(({ movement }) => movement);
    if (group.length > 1) {
      const groupForward = balanceChainScore(group);
      const groupReverse = balanceChainScore([...group].reverse());
      if (groupReverse > groupForward || (groupReverse === groupForward && descending)) {
        group.reverse();
      }
    }
    ordered.push(...group);
    i = j;
  }
  return ordered;
}

// Reconciliação de saldo: saldo final do extrato vs saldo da conta na app
export function checkStatementBalance(movements, accountId) {
  const withBalance = movements.filter((m) => m.balance !== null && m.balance !== undefined);
  if (withBalance.length === 0) return null;

  const sorted = orderMovementsChronologically(withBalance);
  const statementBalance = sorted.at(-1).balance;

  let internalMismatches = 0;
  for (let i = 1; i < sorted.length; i += 1) {
    const expected = sorted[i - 1].balance + sorted[i].amount;
    if (expected !== sorted[i].balance) internalMismatches += 1;
  }

  const accountBalance = transactionRepo.accountBalance(accountId);
  return {
    statement_balance: statementBalance,
    statement_balance_date: sorted.at(-1).date,
    account_balance: accountBalance,
    difference: accountBalance - statementBalance,
    matches: accountBalance === statementBalance,
    internal_mismatches: internalMismatches
  };
}

function processSingleMovement(movement, accountId, counters, { maxExistingId, occurrenceMap }) {
  const occurrenceIndex = getNextOccurrenceIndex(occurrenceMap, movement);
  const externalHash = buildExternalHash({
    accountId,
    date: movement.date,
    amount: movement.amount,
    description: movement.description,
    balance: movement.balance,
    timestamp: movement.timestamp,
    occurrenceIndex
  });

  const existingInQuarantine = quarantineRepo.findByHashInPendingOrIgnored(externalHash);
  if (existingInQuarantine) {
    counters.skippedAlreadyInQuarantine += 1;
    return;
  }

  const suggestions = resolveSuggestions(movement, accountId);

  const exactTx = transactionRepo.findByExternalHash(accountId, externalHash);
  if (exactTx) {
    quarantineRepo.create({
      account_id: accountId,
      date: movement.date,
      amount: movement.amount,
      description: movement.description,
      suggested_category_id: suggestions.category_id,
      suggested_type: suggestions.type,
      matched_transaction_id: exactTx.id,
      reason: 'EXACT_HASH',
      external_hash: externalHash,
      raw_data: movement.raw
    });
    counters.quarantinedCount += 1;
    return;
  }

  const similarTx = findSmartSimilar(movement, accountId, maxExistingId);
  if (similarTx) {
    quarantineRepo.create({
      account_id: accountId,
      date: movement.date,
      amount: movement.amount,
      description: movement.description,
      suggested_category_id: suggestions.category_id,
      suggested_type: suggestions.type,
      matched_transaction_id: similarTx.id,
      reason: 'SIMILAR_MOVEMENT',
      external_hash: externalHash,
      raw_data: movement.raw
    });
    counters.quarantinedCount += 1;
    return;
  }

  const createdTx = transactionRepo.create({
    account_id: accountId,
    category_id: suggestions.category_id,
    person_id: suggestions.person_id,
    date: movement.date,
    amount: movement.amount,
    description: movement.description,
    type: suggestions.type,
    external_hash: externalHash,
    source: 'IMPORT',
    classification_source: suggestions.classification_source
  });

  if (suggestions.tag_ids.length > 0) {
    tagRepo.addTagsToTransaction(createdTx.id, suggestions.tag_ids);
  }
  counters.importedCount += 1;
}

// Main Logic
// Perfis + pré-visualização (parsing, só leitura) vivem em
// services/import/preview.js (ADR 006); dependências injetadas para
// não criar ciclo de imports. API pública inalterada.
const {
  listImportProfiles, saveImportProfile, deleteImportProfile,
  resolveProfileMapping, summarizePreview,
  previewStatementFile, previewStatementFileAsync
} = createImportPreview({ orderMovementsChronologically, getNextOccurrenceIndex, findSmartSimilar });
export {
  listImportProfiles, saveImportProfile, deleteImportProfile,
  summarizePreview, previewStatementFile, previewStatementFileAsync
};

function importParsed({ accountId, parserOverride, effectiveMapping, saveProfileName, analysis, rawRows, deferAutomation = false }) {
  const account = accountRepo.findById(accountId);
  if (!account) {
    throw createHttpError(404, 'Conta não encontrada.');
  }
  // Nunca despejar um extrato bancário na conta Dinheiro por defeito:
  // se o ficheiro identifica a conta, é essa que tem de ser criada/usada.
  if (account.type === 'CASH' && analysis.detectedAccount?.suggested_name) {
    throw createHttpError(400,
      `Este extrato é da conta ${analysis.detectedAccount.suggested_name}, não de Dinheiro. Confirma "Criar/usar conta detetada no ficheiro" para importar para a conta certa.`);
  }

  const parserType = parserOverride || account.parser_type;
  let movements; let ignoredCount; let detection = null; let statementBalance = null;

  const structured = ['ofx', 'qif', 'mt940', 'pdf'].includes(analysis.format);
  if (analysis.format === 'pdf' && analysis.assisted) {
    throw createHttpError(400, analysis.warning);
  }
  if (analysis.balanceValidation && !analysis.balanceValidation.ok) {
    throw createHttpError(422, 'Saldo inicial + movimentos não confere com o saldo final do extrato. Importação recusada para não gravar dados errados.');
  }
  if (structured || effectiveMapping || parserType === 'GENERIC' || parserType === 'MANUAL') {
    ({ movements, ignoredCount } = analysis);
    statementBalance = analysis.statementBalance;
    detection = { format: analysis.format, encoding: analysis.encoding, delimiter: analysis.delimiter,
      confidence: analysis.confidence, mapping: analysis.mapping, headers: analysis.headers,
      detected_account: analysis.detectedAccount || null,
      balance_validation: analysis.balanceValidation || null };
    if (movements.length === 0) {
      throw createHttpError(400, 'Não foi possível reconhecer movimentos neste ficheiro. Usa a pré-visualização e ajusta o mapeamento de colunas.');
    }
  } else {
    ({ movements, ignoredCount } = parseByAccountType(parserType, rawRows, account.currency || 'EUR'));
  }
  // Movimentos noutra moeda nunca entram numa conta de moeda diferente
  // (contam como ignorados; a app não converte câmbio).
  const accountCurrency = String(account.currency || 'EUR').toUpperCase();
  const sameCurrency = movements.filter((m) => !m.currency || m.currency === accountCurrency);
  ignoredCount += movements.length - sameCurrency.length;
  movements = sameCurrency;
  validateMovements(movements);

  const counters = {
    totalParsed: movements.length,
    importedCount: 0,
    quarantinedCount: 0,
    skippedAlreadyInQuarantine: 0,
    ignoredLinesInFile: ignoredCount
  };

  const maxExistingId = transactionRepo.getMaxTransactionId();
  const occurrenceMap = new Map();

  // Atómico: movimentos/quarentena, perfil guardado e saldo final do
  // extrato entram ou falham juntos. A organização automática corre depois
  // (transação própria); se falhar, avisa sem desfazer a importação.
  const warnings = [];
  let balanceCheck = null;
  const db = getDatabase();
  db.transaction(() => {
    for (const movement of movements) {
      processSingleMovement(movement, accountId, counters, { maxExistingId, occurrenceMap });
    }
    if (saveProfileName && detection) {
      const headers = detection.headers || [];
      const nameAt = (idx) => (idx !== undefined && idx >= 0 ? headers[idx] : undefined);
      saveImportProfile({
        name: saveProfileName,
        format: detection.format,
        mapping: {
          dateHeader: nameAt(detection.mapping.date),
          descriptionHeader: nameAt(detection.mapping.description),
          amountHeader: nameAt(detection.mapping.amount),
          balanceHeader: nameAt(detection.mapping.balance),
          debitHeader: nameAt(detection.mapping.debit),
          creditHeader: nameAt(detection.mapping.credit),
          dateFormat: detection.mapping.dateFormat,
          decimalSeparator: detection.mapping.decimalSeparator,
          invertSign: detection.mapping.invertSign
        }
      });
    }
    balanceCheck = checkStatementBalance(movements, accountId);
    if (!balanceCheck && statementBalance !== null && statementBalance !== undefined) {
      const accountBalance = transactionRepo.accountBalance(accountId);
      const sorted = orderMovementsChronologically(movements);
      balanceCheck = { statement_balance: statementBalance,
        statement_balance_date: analysis.statementPeriod?.end || sorted.at(-1)?.date || null,
        account_balance: accountBalance,
        difference: accountBalance - statementBalance, matches: accountBalance === statementBalance,
        internal_mismatches: 0 };
    }
    // Guardar saldo final do extrato (mesmo se tudo duplicado/quarentena):
    // é a referência real da conta, não a soma desde saldo inicial.
    if (balanceCheck?.statement_balance !== null && balanceCheck?.statement_balance !== undefined
        && balanceCheck.statement_balance_date) {
      accountRepo.recordStatementBalance(accountId, balanceCheck.statement_balance, balanceCheck.statement_balance_date);
    }
  })();

  let automation = null;
  if (!deferAutomation) {
    try {
      automation = { ...autoOrganize(), safe: runSafeAutomation({ learn: false }) };
    } catch (error) {
      warnings.push(`Organização automática não concluída: ${error.message}`);
    }
  }
  return { ...counters, committed: true, warnings, automation, balance_check: balanceCheck, detection };
}

export function importStatementFile({
  accountId, fileBuffer, originalName, parserOverride = null,
  mapping = null, profileId = null, saveProfileName = null
}) {
  validateUploadBatch([{ buffer: fileBuffer }]);
  const effectiveMapping = mapping || resolveProfileMapping(profileId);
  const analysis = analyzeStatement(fileBuffer, originalName, effectiveMapping || {});
  const needsRows = ['delimited', 'tsv', 'excel'].includes(analysis.format) && !effectiveMapping && /\.(csv|xls|xlsx)$/i.test(originalName || '');
  return importParsed({ accountId, parserOverride, effectiveMapping, saveProfileName, analysis,
    rawRows: needsRows ? readRowsFromBuffer(fileBuffer, originalName) : null });
}

// Via HTTP: parsers correm em worker isolado (timeout/limites/fila).
export async function importStatementFileAsync({
  accountId, fileBuffer, originalName, parserOverride = null,
  mapping = null, profileId = null, saveProfileName = null, deferAutomation = false
}) {
  validateUploadBatch([{ buffer: fileBuffer }]);
  const effectiveMapping = mapping || resolveProfileMapping(profileId);
  const analysis = await analyzeStatementInWorker(fileBuffer, originalName, effectiveMapping || {});
  const needsRows = ['delimited', 'tsv', 'excel'].includes(analysis.format) && !effectiveMapping && /\.(csv|xls|xlsx)$/i.test(originalName || '');
  return importParsed({ accountId, parserOverride, effectiveMapping, saveProfileName, analysis, deferAutomation,
    rawRows: needsRows ? await readRowsInWorker(fileBuffer, originalName) : null });
}

// Quarentena inteligente + sugestões de regras vivem em
// services/import/quarantine.js (ADR 006); dependências injetadas para
// não criar ciclo de imports. API pública inalterada.
const {
  enrichQuarantineItem, listQuarantine, getQuarantineCount,
  resolveQuarantineItem, bulkResolveQuarantine, undoQuarantineBulk,
  suggestRules
} = createImportQuarantine({ descriptionSimilarity });
export {
  enrichQuarantineItem, listQuarantine, getQuarantineCount,
  resolveQuarantineItem, bulkResolveQuarantine, undoQuarantineBulk,
  suggestRules
};

// --- Upload múltiplo: preview/importação em lote, erros isolados ---
export async function previewBatchAsync({ files, mapping = null, profileId = null, accountId = null }) {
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

export async function importBatchAsync({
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
