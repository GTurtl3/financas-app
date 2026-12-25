// Imports
import { getDatabase } from '../db/database.js';
import * as accountRepo from '../repositories/accountRepository.js';
import * as transactionRepo from '../repositories/transactionRepository.js';
import * as quarantineRepo from '../repositories/quarantineRepository.js';
import * as statsRepo from '../repositories/statsRepository.js';
import { matchRuleForMovement } from './ruleService.js';
import * as tagRepo from '../repositories/tagRepository.js';
import { autoOrganize, matchPortugueseEntitySpec } from './automationService.js';
import { runSafeAutomation } from './organizationService.js';
import * as categoryRepo from '../repositories/categoryRepository.js';
import { readRowsFromBuffer } from '../utils/fileReader.js';
import { parseSantanderRows } from '../utils/parsers/santanderParser.js';
import { parseRevolutRows } from '../utils/parsers/revolutParser.js';
import { buildExternalHash, normalizeText } from '../utils/numberAndDate.js';
import { createHttpError, isPlainObject, optionalId, requireEnum, requireNonEmptyString } from '../utils/validation.js';
import { analyzeStatement, previewFromAnalysis, BUILTIN_PROFILES } from '../utils/universalImport.js';
import { analyzeStatementInWorker, readRowsInWorker } from '../utils/parseInWorker.js';
import { validateMovements, validateUploadBatch } from '../utils/importSecurity.js';
import { snapshotTransactionRefs } from '../utils/transactionRefs.js';

// Variables
const RESOLVE_ACTIONS = ['IMPORT', 'IGNORE'];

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
function categoryCacheKey(name) {
  return String(name || '').toUpperCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
}
function initialCategoryId(description, amount) {
  if (amount >= 0) return null;
  const normalized = categoryCacheKey(description);
  const spec = matchPortugueseEntitySpec(normalized);
  if (!spec) return null;
  // Cache por instância da BD: após apagar/restaurar a BD, ids antigos
  // nunca são reutilizados.
  const db = getDatabase();
  const categoryCount = db.prepare('SELECT COUNT(*) AS n FROM categories').get().n;
  if (!categoryLookupCache || categoryLookupDb !== db
    || categoryLookupCache.size !== categoryCount) {
    categoryLookupDb = db;
    categoryLookupCache = new Map(categoryRepo.findAll().map((c) => [categoryCacheKey(c.name), c]));
  }
  for (const name of [spec.preferredName, ...spec.aliases]) {
    const found = categoryLookupCache.get(categoryCacheKey(name));
    if (found) return found.id;
  }
  return null;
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
export function listImportProfiles() {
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

export function saveImportProfile(payload = {}) {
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

export function deleteImportProfile(id) {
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
export function summarizePreview(analysis, accountId = null) {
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

export function previewStatementFile({ fileBuffer, originalName, mapping = null, profileId = null, accountId = null }) {
  const effectiveMapping = mapping || resolveProfileMapping(profileId) || {};
  const analysis = analyzeStatement(fileBuffer, originalName, effectiveMapping);
  return { ...previewFromAnalysis(analysis), ...summarizePreview(analysis, accountId) };
}

export async function previewStatementFileAsync({ fileBuffer, originalName, mapping = null, profileId = null, accountId = null }) {
  validateUploadBatch([{ buffer: fileBuffer }]);
  const effectiveMapping = mapping || resolveProfileMapping(profileId) || {};
  const analysis = await analyzeStatementInWorker(fileBuffer, originalName, effectiveMapping);
  return { ...previewFromAnalysis(analysis), ...summarizePreview(analysis, accountId) };
}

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

// --- Quarentena inteligente: confiança, recomendação e grupos ---
function quarantineGroupKey(item) {
  const keyword = extractKeyword(item.description) || 'SEM DESCRICAO';
  return `${item.reason}|${keyword}|${item.amount < 0 ? 'OUT' : 'IN'}`;
}

export function enrichQuarantineItem(item) {
  const similarity = item.matched_description
    ? descriptionSimilarity(item.description, item.matched_description) : 0;
  const sameDate = item.matched_date === item.date;
  const duplicateConfidence = item.reason === 'EXACT_HASH'
    ? 100
    : Math.min(95, Math.round(55 + (similarity * 35) + (sameDate ? 10 : 0)));
  return {
    ...item,
    year: Number(String(item.date).slice(0, 4)) || null,
    duplicate_confidence: duplicateConfidence,
    recommendation: duplicateConfidence >= 85 ? 'IGNORE' : 'REVIEW',
    group_key: quarantineGroupKey(item),
    group_label: extractKeyword(item.description) || item.description
  };
}

export function listQuarantine(filters = {}) {
  const options = typeof filters === 'number' || filters === null ? { accountId: filters } : filters;
  return quarantineRepo.findAllPending(options.accountId || null)
    .map(enrichQuarantineItem)
    .filter((item) => !options.year || item.year === Number(options.year))
    .filter((item) => !options.minConfidence || item.duplicate_confidence >= Number(options.minConfidence))
    .filter((item) => !options.recommendation || item.recommendation === options.recommendation)
    .filter((item) => !options.search || normalizeText(item.description).toLowerCase()
      .includes(normalizeText(options.search).toLowerCase()));
}

export function getQuarantineCount() {
  const pending = quarantineRepo.countPending();
  const uncategorized = statsRepo.countUncategorizedTransactions();
  // Badge "Organizar": só contagens SQL baratas. Nunca calcular sugestões
  // aqui: isso varre todos os movimentos e bloqueia o event loop (dashboard
  // e contas ficam em fila). Sugestões calculam-se na aba Limpeza.
  return { pending, uncategorized, suggestions: null, organize_pending: pending + uncategorized };
}

export function resolveQuarantineItem(id, action, overrides = {}) {
  requireEnum(action, RESOLVE_ACTIONS, 'action');
  if (!isPlainObject(overrides)) throw createHttpError(400, 'Opções de resolução inválidas.');
  const overrideCategoryId = overrides.category_id === undefined
    ? undefined : optionalId(overrides.category_id, 'category_id');
  const overrideType = overrides.type === undefined || overrides.type === null
    ? null : requireEnum(overrides.type,
      ['INCOME', 'EXPENSE', 'TRANSFER', 'REFUND', 'DEBT_SETTLEMENT'], 'type');
  const item = quarantineRepo.findById(id);

  if (!item) {
    throw createHttpError(404, 'Registo em quarentena não encontrado.');
  }
  if (item.status !== 'PENDING') {
    throw createHttpError(409, 'Este registo já foi resolvido anteriormente.');
  }

  const db = getDatabase();
  const runResolve = db.transaction(() => {
    if (action === 'IGNORE') {
      return { quarantine: quarantineRepo.markResolved(id, 'IGNORED'), transaction: null };
    }

    const createdTx = transactionRepo.create({
      account_id: item.account_id,
      category_id: overrideCategoryId !== undefined ? overrideCategoryId : item.suggested_category_id,
      date: item.date,
      amount: item.amount,
      description: item.description,
      type: overrideType || item.suggested_type,
      external_hash: item.external_hash,
      source: 'IMPORT',
      classification_source: overrideCategoryId !== undefined
        ? 'manual' : (item.suggested_category_id ? 'import_heuristic' : 'unclassified'),
      is_locked: overrideCategoryId !== undefined ? 1 : 0
    });

    const updatedQuarantine = quarantineRepo.markResolved(id, 'IMPORTED');
    return { quarantine: updatedQuarantine, transaction: createdTx };
  });

  return runResolve();
}

export function bulkResolveQuarantine(ids, action) {
  requireEnum(action, RESOLVE_ACTIONS, 'action');
  if (!Array.isArray(ids)) throw createHttpError(400, 'ids tem de ser uma lista.');
  if (ids.length > 2000) throw createHttpError(400, 'Máximo de 2000 registos por lote.');
  const uniqueIds = [...new Set(ids.map(Number).filter(Boolean))];
  if (uniqueIds.length === 0) {
    throw createHttpError(400, 'Indica pelo menos um ID para resolver em lote.');
  }
  const db = getDatabase();
  return db.transaction(() => {
    const snapshot = [];
    for (const id of uniqueIds) {
      const result = resolveQuarantineItem(id, action);
      snapshot.push({ quarantine_id: id, transaction_id: result.transaction?.id || null });
    }
    const audit = db.prepare(
      "INSERT INTO audit_log (action, entity, details) VALUES ('QUARANTINE_BULK', 'import_quarantine', ?)"
    ).run(JSON.stringify({ action, snapshot }));
    return { processed: snapshot.length, batch_id: Number(audit.lastInsertRowid), action };
  })();
}

export function undoQuarantineBulk(batchId) {
  const db = getDatabase();
  const entry = db.prepare('SELECT * FROM audit_log WHERE id = ?').get(Number(batchId));
  if (!entry || entry.action !== 'QUARANTINE_BULK' || entry.undone_at) {
    throw createHttpError(400, 'Esta ação não pode ser desfeita.');
  }
  const { snapshot = [] } = JSON.parse(entry.details || '{}');
  return db.transaction(() => {
    for (const item of [...snapshot].reverse()) {
      if (item.transaction_id) {
        // Se o movimento importado já foi ligado/acertado entretanto,
        // desfazer apagá-lo-ia e partiria essas referências.
        const refs = snapshotTransactionRefs(db, [item.transaction_id]);
        const tx = db.prepare('SELECT linked_transaction_id FROM transactions WHERE id = ?')
          .get(item.transaction_id);
        if (refs.length > 0 || tx?.linked_transaction_id) {
          throw createHttpError(409, 'Um movimento importado já tem ligações ou acertos; desfaz primeiro essas ligações.');
        }
        db.prepare('DELETE FROM transaction_tags WHERE transaction_id = ?').run(item.transaction_id);
        db.prepare('DELETE FROM transactions WHERE id = ?').run(item.transaction_id);
      }
      db.prepare("UPDATE import_quarantine SET status = 'PENDING', resolved_at = NULL WHERE id = ?")
        .run(item.quarantine_id);
    }
    db.prepare("UPDATE audit_log SET undone_at = datetime('now') WHERE id = ?").run(entry.id);
    return { undone: snapshot.length, batch_id: entry.id };
  })();
}

// Sugestões de regras: padrões repetidos sem categoria (sugerir, nunca aplicar)
export function suggestRules(minCount = 3) {
  const db = getDatabase();
  const uncategorized = db.prepare(`
    SELECT description, COUNT(*) AS total
    FROM transactions
    WHERE category_id IS NULL AND type = 'EXPENSE'
    GROUP BY description
  `).all();
  const categorized = db.prepare(`
    SELECT t.description, t.category_id, c.name AS category_name, COUNT(*) AS total
    FROM transactions t
    JOIN categories c ON c.id = t.category_id
    WHERE t.category_id IS NOT NULL
    GROUP BY t.description, t.category_id
  `).all();
  const existingKeywords = new Set(
    db.prepare('SELECT keyword FROM categorization_rules').all()
      .map((r) => normalizeText(r.keyword).toUpperCase())
  );

  const groups = new Map();
  for (const row of uncategorized) {
    const keyword = extractKeyword(row.description);
    if (!keyword || existingKeywords.has(keyword)) continue;
    const group = groups.get(keyword) || { keyword, count: 0, examples: [] };
    group.count += row.total;
    if (group.examples.length < 3) group.examples.push(row.description);
    groups.set(keyword, group);
  }

  const categorizedByKeyword = new Map();
  for (const row of categorized) {
    const keyword = extractKeyword(row.description);
    const current = categorizedByKeyword.get(keyword);
    if (!current || row.total > current.total) categorizedByKeyword.set(keyword, row);
  }
  return [...groups.values()]
    .filter((g) => g.count >= minCount)
    .map((g) => {
      const match = categorizedByKeyword.get(g.keyword);
      return {
        ...g,
        suggested_category_id: match?.category_id || null,
        suggested_category_name: match?.category_name || null
      };
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);
}

function extractKeyword(description) {
  const words = normalizeText(description).toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w));
  if (words.length === 0) return null;
  return words.slice(0, 2).join(' ');
}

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
