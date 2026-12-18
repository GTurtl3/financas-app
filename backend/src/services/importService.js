// Imports
import { getDatabase } from '../db/database.js';
import * as accountRepo from '../repositories/accountRepository.js';
import * as transactionRepo from '../repositories/transactionRepository.js';
import * as quarantineRepo from '../repositories/quarantineRepository.js';
import { matchRuleForMovement } from './ruleService.js';
import * as tagRepo from '../repositories/tagRepository.js';
import { autoOrganize } from './automationService.js';
import { readRowsFromBuffer } from '../utils/fileReader.js';
import { parseSantanderRows } from '../utils/parsers/santanderParser.js';
import { parseRevolutRows } from '../utils/parsers/revolutParser.js';
import { buildExternalHash, normalizeText } from '../utils/numberAndDate.js';
import { createHttpError, requireEnum } from '../utils/validation.js';

// Variables
const RESOLVE_ACTIONS = ['IMPORT', 'IGNORE'];

// Helper Methods
function parseByAccountType(parserType, rawRows) {
  if (parserType === 'SANTANDER') return parseSantanderRows(rawRows);
  if (parserType === 'REVOLUT') return parseRevolutRows(rawRows);
  throw createHttpError(400, 'Esta conta está configurada como MANUAL e não suporta importação automática.');
}

function resolveSuggestions(movement, accountId) {
  const ruleMatch = matchRuleForMovement(movement.description, accountId);
  const defaultType = movement.amount < 0 ? 'EXPENSE' : 'INCOME';

  return {
    category_id: ruleMatch.category_id,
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

// Duplicado provável: mesmo valor e (mesma data OU descrição muito semelhante
// em ±2 dias). Evita quarentena por coincidência de valor em dias próximos.
function findSmartSimilar(movement, accountId, maxExistingId) {
  const candidates = transactionRepo.findSimilarCandidates(
    accountId, movement.amount, movement.date, maxExistingId
  );
  let best = null;
  for (const candidate of candidates) {
    const similarity = descriptionSimilarity(movement.description, candidate.description);
    const sameDate = candidate.date === movement.date;
    if (!sameDate && similarity < 0.5) continue;
    const score = similarity + (sameDate ? 0.5 : 0);
    if (!best || score > best.score) best = { candidate, score };
  }
  return best?.candidate || null;
}

// Reconciliação de saldo: saldo final do extrato vs saldo da conta na app
export function checkStatementBalance(movements, accountId) {
  const withBalance = movements.filter((m) => m.balance !== null && m.balance !== undefined);
  if (withBalance.length === 0) return null;

  const sorted = [...withBalance].sort((a, b) => a.date.localeCompare(b.date));
  const statementBalance = sorted.at(-1).balance;

  let internalMismatches = 0;
  for (let i = 1; i < sorted.length; i += 1) {
    const expected = sorted[i - 1].balance + sorted[i].amount;
    if (expected !== sorted[i].balance) internalMismatches += 1;
  }

  const accountBalance = transactionRepo.accountBalance(accountId);
  return {
    statement_balance: statementBalance,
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
    source: 'IMPORT'
  });

  if (suggestions.tag_ids.length > 0) {
    tagRepo.addTagsToTransaction(createdTx.id, suggestions.tag_ids);
  }
  counters.importedCount += 1;
}

// Main Logic
export function importStatementFile({ accountId, fileBuffer, originalName, parserOverride = null }) {
  const account = accountRepo.findById(accountId);
  if (!account) {
    throw createHttpError(404, 'Conta não encontrada.');
  }

  const parserType = parserOverride || account.parser_type;
  const rawRows = readRowsFromBuffer(fileBuffer, originalName);
  const { movements, ignoredCount } = parseByAccountType(parserType, rawRows);

  const counters = {
    totalParsed: movements.length,
    importedCount: 0,
    quarantinedCount: 0,
    skippedAlreadyInQuarantine: 0,
    ignoredLinesInFile: ignoredCount
  };

  const maxExistingId = transactionRepo.getMaxTransactionId();
  const occurrenceMap = new Map();

  const db = getDatabase();
  const runBatch = db.transaction(() => {
    for (const movement of movements) {
      processSingleMovement(movement, accountId, counters, { maxExistingId, occurrenceMap });
    }
  });

  runBatch();

  const automation = autoOrganize();
  const balanceCheck = checkStatementBalance(movements, accountId);
  return { ...counters, automation, balance_check: balanceCheck };
}

export function listQuarantine(accountId = null) {
  return quarantineRepo.findAllPending(accountId);
}

export function getQuarantineCount() {
  return { pending: quarantineRepo.countPending() };
}

export function resolveQuarantineItem(id, action, overrides = {}) {
  requireEnum(action, RESOLVE_ACTIONS, 'action');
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
      category_id: overrides.category_id !== undefined ? overrides.category_id : item.suggested_category_id,
      date: item.date,
      amount: item.amount,
      description: item.description,
      type: overrides.type || item.suggested_type,
      external_hash: item.external_hash,
      source: 'IMPORT'
    });

    const updatedQuarantine = quarantineRepo.markResolved(id, 'IMPORTED');
    return { quarantine: updatedQuarantine, transaction: createdTx };
  });

  return runResolve();
}

export function bulkResolveQuarantine(ids, action) {
  requireEnum(action, RESOLVE_ACTIONS, 'action');
  if (!Array.isArray(ids) || ids.length === 0) {
    throw createHttpError(400, 'Indica pelo menos um ID para resolver em lote.');
  }

  const results = [];
  for (const id of ids) {
    results.push(resolveQuarantineItem(Number(id), action));
  }
  return { processed: results.length };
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

  return [...groups.values()]
    .filter((g) => g.count >= minCount)
    .map((g) => {
      const match = categorized
        .filter((c) => extractKeyword(c.description) === g.keyword)
        .sort((a, b) => b.total - a.total)[0];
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
