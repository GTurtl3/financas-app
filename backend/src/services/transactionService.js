// Imports
import { getDatabase } from '../db/database.js';
import * as transactionRepo from '../repositories/transactionRepository.js';
import * as accountRepo from '../repositories/accountRepository.js';
import * as categoryRepo from '../repositories/categoryRepository.js';
import * as personRepo from '../repositories/personRepository.js';
import { matchRuleForMovement } from './ruleService.js';
import * as tagRepo from '../repositories/tagRepository.js';
import * as tagService from './tagService.js';
import { logAudit } from './auditService.js';
import { assertUndoNoConflict, captureAfterState } from './auditSnapshot.js';
import { merchantKey } from '../utils/merchant.js';
import { restoreTransactionRefs, snapshotTransactionRefs } from '../utils/transactionRefs.js';
import {
  createHttpError,
  requireEnum,
  requireInteger,
  requireNonEmptyString,
  optionalId,
  optionalString,
  requireIdArray,
  requirePlainObject,
  requirePositiveInteger,
  requireValidDate
} from '../utils/validation.js';

// Variables
const TRANSACTION_TYPES = ['EXPENSE', 'INCOME', 'TRANSFER', 'REFUND', 'DEBT_SETTLEMENT'];
const ALLOWED_SORT_BY = ['date', 'description', 'amount', 'account', 'category', 'type'];
const ALLOWED_SORT_DIR = ['asc', 'desc'];

// Helper Methods
function assertRelationsExist(accountId, categoryId, personId) {
  if (!accountRepo.findById(accountId)) {
    throw createHttpError(400, 'A conta indicada não existe.');
  }
  if (categoryId !== null && categoryId !== undefined && !categoryRepo.findById(categoryId)) {
    throw createHttpError(400, 'A categoria indicada não existe.');
  }
  if (personId !== null && personId !== undefined && !personRepo.findById(personId)) {
    throw createHttpError(400, 'O perfil (Pessoa/Entidade) indicado não existe.');
  }
}

function inferDefaultType(amount) {
  return amount < 0 ? 'EXPENSE' : 'INCOME';
}

function parseQueryFilters(query = {}) {
  requirePlainObject(query, 'filters');
  const idFilter = (value, field) => (value === undefined || value === '' ? null : optionalId(value, field));
  if (query.search !== undefined && typeof query.search !== 'string') {
    throw createHttpError(400, 'O campo "search" deve ser texto.');
  }
  if (query.type !== undefined && query.type !== '' && typeof query.type !== 'string') {
    throw createHttpError(400, 'O campo "type" deve ser texto.');
  }
  return {
    accountId: idFilter(query.accountId, 'accountId'),
    categoryId: idFilter(query.categoryId, 'categoryId'),
    personId: idFilter(query.personId, 'personId'),
    tagId: idFilter(query.tagId, 'tagId'),
    type: query.type ? requireEnum(query.type, TRANSACTION_TYPES, 'type') : null,
    startDate: query.startDate ? requireValidDate(query.startDate, 'startDate') : null,
    endDate: query.endDate ? requireValidDate(query.endDate, 'endDate') : null,
    uncategorized: query.uncategorized === 'true' || query.uncategorized === true,
    search: query.search ? query.search.trim().slice(0, 200) : null
  };
}

function parseOptionalId(rawValue, fieldName) {
  if (rawValue === null || rawValue === undefined || rawValue === '') {
    return null;
  }
  return requirePositiveInteger(Number(rawValue), fieldName);
}

function getDaysDiffAbs(dateA, dateB) {
  const msA = Date.parse(`${dateA}T00:00:00Z`);
  const msB = Date.parse(`${dateB}T00:00:00Z`);
  return Math.abs(Math.round((msA - msB) / 86400000));
}

// Pista de transferência: sem ela, valor igual em contas diferentes pode
// ser coincidência (salário vs renda) e NÃO se liga automaticamente.
const TRANSFER_HINT = /revolut|santander|top-up|topup|\btrf\b|transfer|mb\s*way|mbway/i;

function hasTransferHint(outTx, inTx) {
  return outTx.type === 'TRANSFER' || inTx.type === 'TRANSFER'
    || TRANSFER_HINT.test(`${outTx.description} ${inTx.description}`);
}

function scoreTransferPair(outTx, inTx, daysDiff) {
  let score = 100 - daysDiff * 20;
  if (outTx.type === 'TRANSFER' || inTx.type === 'TRANSFER') score += 15;
  if (TRANSFER_HINT.test(`${outTx.description} ${inTx.description}`)) score += 10;
  return score;
}

function buildRankedCandidatePairs(candidates) {
  const outgoing = candidates.filter((t) => t.amount < 0);
  const incoming = candidates.filter((t) => t.amount > 0);
  const scoredPairs = [];

  for (const outTx of outgoing) {
    const absOut = Math.abs(outTx.amount);
    for (const inTx of incoming) {
      if (outTx.account_id === inTx.account_id) continue;
      if (inTx.amount !== absOut) continue;

      const daysDiff = getDaysDiffAbs(outTx.date, inTx.date);
      if (daysDiff > 2) continue;
      if (!hasTransferHint(outTx, inTx)) continue;

      scoredPairs.push({
        outTx,
        inTx,
        score: scoreTransferPair(outTx, inTx, daysDiff)
      });
    }
  }

  return scoredPairs.sort((a, b) => b.score - a.score);
}

function extractCleanEntityKey(description) {
  return merchantKey(description) || 'OUTROS';
}

// Validation
// Ligação manual tem de ser um par válido: existe, sinais opostos, mesmo
// valor absoluto e o alvo não está ligado a outro movimento.
function validateLinkedId(linkedId, { amount, selfId = null } = {}) {
  if (linkedId === null || linkedId === undefined) return null;
  const id = optionalId(linkedId, 'linked_transaction_id');
  if (selfId !== null && id === selfId) {
    throw createHttpError(400, 'Não é possível ligar um movimento a si próprio.');
  }
  const target = transactionRepo.findById(id);
  if (!target) throw createHttpError(400, 'O movimento ligado indicado não existe.');
  if (target.linked_transaction_id && target.linked_transaction_id !== selfId) {
    throw createHttpError(400, 'O movimento indicado já está ligado a outro.');
  }
  if (amount !== undefined && (Math.sign(target.amount) === Math.sign(amount)
    || Math.abs(target.amount) !== Math.abs(amount))) {
    throw createHttpError(400, 'Movimentos ligados devem ter sinais opostos e o mesmo valor absoluto.');
  }
  return id;
}

function validateCreatePayload(payload) {
  requirePlainObject(payload);
  const accountId = requirePositiveInteger(payload.account_id, 'account_id');
  const amount = requireInteger(payload.amount, 'amount');
  if (amount === 0) {
    throw createHttpError(400, 'O valor do movimento não pode ser zero.');
  }

  const description = requireNonEmptyString(payload.description, 'description');
  const date = requireValidDate(payload.date, 'date');
  const personId = parseOptionalId(payload.person_id, 'person_id');

  let categoryId = parseOptionalId(payload.category_id, 'category_id');
  let resolvedPersonId = personId;
  let type = payload.type ? requireEnum(payload.type, TRANSACTION_TYPES, 'type') : null;
  const explicitTagIds = payload.tag_ids !== undefined ? tagService.assertTagIdsExist(payload.tag_ids) : [];

  const explicitCategory = categoryId !== null;
  const ruleMatch = matchRuleForMovement(description, accountId);
  if (categoryId === null) categoryId = ruleMatch.category_id;
  if (resolvedPersonId === null) resolvedPersonId = ruleMatch.person_id;
  if (type === null) type = ruleMatch.auto_type || inferDefaultType(amount);

  const mergedTagIds = [...new Set([...explicitTagIds, ...ruleMatch.tag_ids])];
  assertRelationsExist(accountId, categoryId, resolvedPersonId);

  return {
    account_id: accountId,
    category_id: categoryId,
    person_id: resolvedPersonId,
    date,
    amount,
    description,
    notes: optionalString(payload.notes, 'notes'),
    type,
    linked_transaction_id: validateLinkedId(payload.linked_transaction_id, { amount }),
    source: 'MANUAL',
    classification_source: explicitCategory ? 'manual'
      : (categoryId ? 'rule' : 'unclassified'),
    is_locked: explicitCategory ? 1 : 0,
    tag_ids: mergedTagIds
  };
}

function validateUpdatePayload(existing, payload) {
  requirePlainObject(payload);
  const accountId = payload.account_id !== undefined
    ? requirePositiveInteger(payload.account_id, 'account_id')
    : existing.account_id;

  const categoryId = payload.category_id !== undefined
    ? parseOptionalId(payload.category_id, 'category_id')
    : existing.category_id;

  const personId = payload.person_id !== undefined
    ? parseOptionalId(payload.person_id, 'person_id')
    : existing.person_id;

  assertRelationsExist(accountId, categoryId, personId);

  const amount = payload.amount !== undefined
    ? requireInteger(payload.amount, 'amount')
    : existing.amount;

  if (amount === 0) {
    throw createHttpError(400, 'O valor do movimento não pode ser zero.');
  }

  return {
    account_id: accountId,
    category_id: categoryId,
    person_id: personId,
    date: payload.date !== undefined ? requireValidDate(payload.date, 'date') : existing.date,
    amount,
    description: payload.description !== undefined
      ? requireNonEmptyString(payload.description, 'description')
      : existing.description,
    notes: payload.notes !== undefined ? optionalString(payload.notes, 'notes') : existing.notes,
    type: payload.type !== undefined ? requireEnum(payload.type, TRANSACTION_TYPES, 'type') : existing.type,
    linked_transaction_id: payload.linked_transaction_id !== undefined
      && payload.linked_transaction_id !== existing.linked_transaction_id
      ? validateLinkedId(payload.linked_transaction_id, { amount, selfId: existing.id })
      : existing.linked_transaction_id
  };
}

// Main Logic
export function listTransactions(query = {}) {
  requirePlainObject(query, 'query');
  const filters = parseQueryFilters(query);
  // limit/offset numéricos são limitados (contrato existente); tipos
  // malformados (objeto/array/boolean/texto não numérico) são 400.
  const parsePageValue = (value, fallback, field) => {
    if (value === undefined) return fallback;
    if (typeof value !== 'number' && typeof value !== 'string') {
      throw createHttpError(400, `O campo "${field}" é inválido.`);
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) throw createHttpError(400, `O campo "${field}" é inválido.`);
    return Math.trunc(parsed);
  };
  const limit = Math.min(200, Math.max(1, parsePageValue(query.limit, 50, 'limit')));
  const offset = Math.min(1000000, Math.max(0, parsePageValue(query.offset, 0, 'offset')));
  const sortBy = query.sortBy ? requireEnum(query.sortBy, ALLOWED_SORT_BY, 'sortBy') : 'date';
  const sortDir = query.sortDir
    ? requireEnum(String(query.sortDir).toLowerCase(), ALLOWED_SORT_DIR, 'sortDir')
    : 'desc';

  return transactionRepo.findAll(filters, { limit, offset, sortBy, sortDir });
}

export function getTransactionById(id) {
  const tx = transactionRepo.findById(id);
  if (!tx) {
    throw createHttpError(404, 'Movimento não encontrado.');
  }
  return tx;
}

export function createTransaction(payload) {
  const { tag_ids, ...validData } = validateCreatePayload(payload);
  const created = transactionRepo.create(validData);
  if (tag_ids.length > 0) {
    tagRepo.setTagsForTransaction(created.id, tag_ids);
    return transactionRepo.findById(created.id);
  }
  return created;
}

export function createInternalTransfer(payload) {
  requirePlainObject(payload);
  const fromAccountId = requirePositiveInteger(payload.from_account_id, 'from_account_id');
  const toAccountId = requirePositiveInteger(payload.to_account_id, 'to_account_id');

  if (fromAccountId === toAccountId) {
    throw createHttpError(400, 'A conta de origem e destino devem ser diferentes.');
  }

  assertRelationsExist(fromAccountId, null, null);
  assertRelationsExist(toAccountId, null, null);

  const amount = requirePositiveInteger(payload.amount, 'amount');
  const date = requireValidDate(payload.date, 'date');
  const description = payload.description
    ? requireNonEmptyString(payload.description, 'description')
    : 'Transferência Interna';

  return transactionRepo.createTransferPair({
    fromAccountId,
    toAccountId,
    amount,
    date,
    description,
    notes: optionalString(payload.notes, 'notes')
  });
}

export function linkTransactions(idA, idB, mode = 'TRANSFER') {
  requireEnum(mode, ['TRANSFER', 'REFUND'], 'mode');
  const txA = getTransactionById(optionalId(idA, 'transaction_id'));
  const txB = getTransactionById(optionalId(idB, 'linked_transaction_id'));

  if (txA.id === txB.id) {
    throw createHttpError(400, 'Não é possível ligar um movimento a si próprio.');
  }
  // Já ligados (incl. ligação assimétrica de um terceiro) nunca se sobrescreve.
  const db = getDatabase();
  const inbound = db.prepare(
    'SELECT id FROM transactions WHERE linked_transaction_id IN (?, ?) AND id NOT IN (?, ?)'
  ).all(txA.id, txB.id, txA.id, txB.id);
  if (txA.linked_transaction_id || txB.linked_transaction_id || inbound.length) {
    throw createHttpError(409, 'Um dos movimentos já está ligado a outro. Desliga-o primeiro.');
  }
  if (Math.sign(txA.amount) === Math.sign(txB.amount)) {
    throw createHttpError(400, 'Movimentos ligados devem ter sinais opostos (saída e entrada).');
  }
  if (Math.abs(txA.amount) !== Math.abs(txB.amount)) {
    throw createHttpError(400, 'Movimentos ligados devem ter o mesmo valor absoluto.');
  }
  if (mode === 'TRANSFER' && txA.account_id === txB.account_id) {
    throw createHttpError(400, 'Uma transferência liga movimentos de contas diferentes.');
  }

  if (mode === 'REFUND') {
    const [expenseTx, refundTx] = txA.amount < 0 ? [txA, txB] : [txB, txA];
    return transactionRepo.linkPair(expenseTx.id, refundTx.id, 'EXPENSE', 'REFUND', { manual: true });
  }

  return transactionRepo.linkPair(txA.id, txB.id, 'TRANSFER', 'TRANSFER', { manual: true });
}

export function updateTransaction(id, payload) {
  const existing = getTransactionById(id);
  const validData = validateUpdatePayload(existing, payload);
  const hasTagIds = Object.hasOwn(payload, 'tag_ids');
  const validTagIds = hasTagIds ? tagService.assertTagIdsExist(payload.tag_ids) : null;

  transactionRepo.update(id, {
    ...validData,
    lock_classification: Object.hasOwn(payload, 'category_id')
      || Object.hasOwn(payload, 'type')
  });
  if (hasTagIds) {
    tagRepo.setTagsForTransaction(id, validTagIds);
  }
  return transactionRepo.findById(id);
}

function resolveBulkIds(payload) {
  requirePlainObject(payload);
  let uniqueIds;
  if (payload.all_filtered === true) {
    const expectedCount = requirePositiveInteger(Number(payload.expected_count), 'expected_count');
    const excluded = new Set(payload.excluded_ids === undefined
      ? [] : requireIdArray(payload.excluded_ids, 'excluded_ids'));
    uniqueIds = transactionRepo.findIdsByFilters(parseQueryFilters(payload.filters || {}))
      .filter((id) => !excluded.has(id));
    if (uniqueIds.length !== expectedCount) {
      throw createHttpError(409, 'A contagem filtrada mudou. Atualiza a lista e confirma novamente.');
    }
  } else {
    if (!Array.isArray(payload.ids) || payload.ids.length === 0) {
      throw createHttpError(400, 'Indica uma lista não vazia de IDs em "ids".');
    }
    uniqueIds = [...new Set(requireIdArray(payload.ids, 'ids'))];
  }
  if (uniqueIds.length === 0 || uniqueIds.length > 10000) {
    throw createHttpError(400, 'O máximo permitido por operação em massa é de 10000 movimentos.');
  }
  return uniqueIds;
}

export function bulkDeleteTransactions(payload) {
  const uniqueIds = resolveBulkIds(payload || {});
  const db = getDatabase();
  return db.transaction(() => {
    const refs = snapshotTransactionRefs(db, uniqueIds);
    const snapshot = uniqueIds.map((id) => {
      const tx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id);
      if (!tx) return null;
      return {
        ...tx,
        tag_ids: db.prepare('SELECT tag_id FROM transaction_tags WHERE transaction_id = ?').all(id).map((r) => r.tag_id),
        refs: refs.filter((ref) => ref.transaction_id === id)
      };
    }).filter(Boolean);
    for (const tx of snapshot) {
      db.prepare(`UPDATE transactions SET linked_transaction_id = NULL, updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE linked_transaction_id = ?`).run(tx.id);
      db.prepare('DELETE FROM transactions WHERE id = ?').run(tx.id);
    }
    const audit = db.prepare("INSERT INTO audit_log (action, entity, details) VALUES ('TRANSACTION_BULK_DELETE', 'transaction', ?)")
      .run(JSON.stringify({ snapshot }));
    return { deletedCount: snapshot.length, batch_id: Number(audit.lastInsertRowid) };
  })();
}

export function bulkUpdateTransactions(payload) {
  requirePlainObject(payload);
  const hasCategory = Object.hasOwn(payload, 'category_id');
  const hasType = Object.hasOwn(payload, 'type');
  const hasPersonId = Object.hasOwn(payload, 'person_id');
  const hasAddTags = Object.hasOwn(payload, 'add_tag_ids');
  const hasRemoveTags = Object.hasOwn(payload, 'remove_tag_ids');
  if (!hasCategory && !hasType && !hasPersonId && !hasAddTags && !hasRemoveTags) {
    throw createHttpError(400, 'Indica pelo menos um campo ou tag para atualizar.');
  }

  const uniqueIds = resolveBulkIds(payload);

  const fields = {};
  if (hasCategory) {
    const categoryId = parseOptionalId(payload.category_id, 'category_id');
    if (categoryId !== null && !categoryRepo.findById(categoryId)) throw createHttpError(400, 'A categoria indicada não existe.');
    fields.category_id = categoryId;
  }
  if (hasType) fields.type = requireEnum(payload.type, TRANSACTION_TYPES, 'type');
  if (hasPersonId) {
    const personId = parseOptionalId(payload.person_id, 'person_id');
    if (personId !== null && !personRepo.findById(personId)) throw createHttpError(400, 'O perfil (Pessoa/Entidade) indicado não existe.');
    fields.person_id = personId;
  }
  const addTagIds = hasAddTags ? tagService.assertTagIdsExist(payload.add_tag_ids) : [];
  const removeTagIds = hasRemoveTags ? tagService.assertTagIdsExist(payload.remove_tag_ids) : [];

  const db = getDatabase();
  return db.transaction(() => {
    const snapshot = uniqueIds.map((id) => {
      const tx = db.prepare(`SELECT category_id, person_id, type, is_locked,
        classification_source, review_status FROM transactions WHERE id = ?`).get(id);
      return tx ? { transaction_id: id, ...tx, tag_ids: db.prepare('SELECT tag_id FROM transaction_tags WHERE transaction_id = ?').all(id).map((r) => r.tag_id) } : null;
    }).filter(Boolean);
    let updatedCount = 0;
    if (Object.keys(fields).length > 0) updatedCount = transactionRepo.bulkUpdate(snapshot.map((x) => x.transaction_id), fields).updatedCount;
    const ids = snapshot.map((x) => x.transaction_id);
    const tagsAdded = addTagIds.length ? tagRepo.addTagsToTransactionsBulk(ids, addTagIds) : 0;
    const tagsRemoved = removeTagIds.length ? tagRepo.removeTagsFromTransactionsBulk(ids, removeTagIds) : 0;
    const audit = db.prepare("INSERT INTO audit_log (action, entity, details, after_json) VALUES ('TRANSACTION_BULK', 'transaction', ?, ?)")
      .run(JSON.stringify({ snapshot }),
        JSON.stringify(captureAfterState(db, ids)));
    return {
      updatedCount: updatedCount || (tagsAdded > 0 || tagsRemoved > 0 ? ids.length : 0),
      tagsAdded, tagsRemoved, batch_id: Number(audit.lastInsertRowid)
    };
  })();
}

// Pares prováveis sem ambiguidade, com confiança para seleção em lote.
// Mesmo algoritmo do auto-link: valor igual, sinais opostos, contas
// diferentes, ±2 dias e pista de transferência (incl. TRF simples).
export function previewInternalTransferPairs() {
  const candidates = transactionRepo.findAutoLinkTransferCandidates();
  const rankedPairs = buildRankedCandidatePairs(candidates);
  const bestScoreById = new Map();
  const bestCountById = new Map();
  for (const pair of rankedPairs) {
    for (const tx of [pair.outTx, pair.inTx]) {
      const best = bestScoreById.get(tx.id);
      if (best === undefined || pair.score > best) {
        bestScoreById.set(tx.id, pair.score);
        bestCountById.set(tx.id, 1);
      } else if (pair.score === best) {
        bestCountById.set(tx.id, bestCountById.get(tx.id) + 1);
      }
    }
  }
  const ambiguous = new Set(
    [...bestCountById.entries()].filter(([, count]) => count > 1).map(([id]) => id)
  );
  const usedIds = new Set();
  const pairs = [];
  for (const item of rankedPairs) {
    if (usedIds.has(item.outTx.id) || usedIds.has(item.inTx.id)) continue;
    if (ambiguous.has(item.outTx.id) || ambiguous.has(item.inTx.id)) continue;
    usedIds.add(item.outTx.id);
    usedIds.add(item.inTx.id);
    const daysDiff = getDaysDiffAbs(item.outTx.date, item.inTx.date);
    const confidence = Math.min(0.99,
      [0.95, 0.9, 0.85][daysDiff]
      + (item.outTx.type === 'TRANSFER' || item.inTx.type === 'TRANSFER' ? 0.03 : 0));
    pairs.push({
      out_transaction: item.outTx,
      in_transaction: item.inTx,
      amount: Math.abs(item.outTx.amount),
      days_diff: daysDiff,
      confidence
    });
  }
  return { pairs, skipped_ambiguous: ambiguous.size };
}

export function autoLinkTransferPairs(payload = {}) {
  const preview = previewInternalTransferPairs();
  let matchedPairs = preview.pairs;
  if (Array.isArray(payload?.pairs)) {
    if (!payload.pairs.length || payload.pairs.length > 500) {
      throw createHttpError(400, 'Seleciona entre 1 e 500 pares para ligar.');
    }
    const byKey = new Map(preview.pairs.map((pair) => [
      [pair.out_transaction.id, pair.in_transaction.id].sort((a, b) => a - b).join(':'), pair
    ]));
    matchedPairs = payload.pairs.map((pair) => {
      if (!Array.isArray(pair) || pair.length !== 2) {
        throw createHttpError(400, 'Par inválido para ligar.');
      }
      const found = byKey.get(pair.map(Number).sort((a, b) => a - b).join(':'));
      if (!found) {
        throw createHttpError(409, 'Os pares mudaram. Atualiza a lista e tenta outra vez.');
      }
      return found;
    });
    if (new Set(matchedPairs.map((pair) => pair.out_transaction.id)).size !== matchedPairs.length) {
      throw createHttpError(400, 'Pares repetidos na seleção.');
    }
  }
  if (payload?.expected_count !== undefined
    && Number(payload.expected_count) !== matchedPairs.length) {
    throw createHttpError(409, 'Os pares mudaram. Atualiza a lista e tenta outra vez.');
  }
  matchedPairs = matchedPairs.map((pair) => ({
    outTx: pair.out_transaction, inTx: pair.in_transaction
  }));
  const db = getDatabase();
  const { linkedPairs, batchId } = db.transaction(() => {
    const snapshot = matchedPairs.flatMap(({ outTx, inTx }) => [outTx, inTx].map((tx) => ({
      transaction_id: tx.id,
      type: tx.type,
      linked_transaction_id: tx.linked_transaction_id ?? null,
      is_locked: tx.is_locked ?? 0,
      classification_source: tx.classification_source ?? 'unclassified',
      review_status: tx.review_status ?? 'needs_review'
    })));
    const linked = matchedPairs.map(({ outTx, inTx }) => {
      const [updatedOut, updatedIn] = transactionRepo.linkPair(
        outTx.id,
        inTx.id,
        'TRANSFER',
        'TRANSFER'
      );
      return { out_transaction: updatedOut, in_transaction: updatedIn };
    });
    let auditId = null;
    if (linked.length) {
      const audit = db.prepare(
        "INSERT INTO audit_log (action, entity, details, after_json) VALUES ('TRANSFER_AUTO_LINK', 'transaction', ?, ?)"
      ).run(JSON.stringify({ snapshot }),
        JSON.stringify(captureAfterState(db, snapshot.map((x) => x.transaction_id))));
      auditId = Number(audit.lastInsertRowid);
    }
    return { linkedPairs: linked, batchId: auditId };
  })();

  return {
    linkedPairsCount: linkedPairs.length,
    pairs: linkedPairs,
    batch_id: batchId,
    undoable: Boolean(batchId),
    skipped_ambiguous: preview.skipped_ambiguous
  };
}

export function undoAutoLinkTransfers(batchId, { force = false } = {}) {
  const db = getDatabase();
  const entry = db.prepare('SELECT * FROM audit_log WHERE id = ?').get(Number(batchId));
  if (!entry || entry.action !== 'TRANSFER_AUTO_LINK' || entry.undone_at) {
    throw createHttpError(400, 'Esta ação não pode ser desfeita.');
  }
  assertUndoNoConflict(db, entry, { force });
  const { snapshot = [] } = JSON.parse(entry.details || '{}');
  return db.transaction(() => {
    for (const item of snapshot) {
      db.prepare(`UPDATE transactions SET type = ?, linked_transaction_id = ?,
          is_locked = ?, classification_source = ?, review_status = ?,
          updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ?`)
        .run(item.type, item.linked_transaction_id ?? null,
          item.is_locked ?? 0, item.classification_source ?? 'unclassified',
          item.review_status ?? 'needs_review', item.transaction_id);
    }
    db.prepare("UPDATE audit_log SET undone_at = datetime('now') WHERE id = ?").run(entry.id);
    return { undone: snapshot.length / 2, batch_id: entry.id };
  })();
}

export function getUncategorizedGroups() {
  const rows = transactionRepo.findUncategorizedForGrouping();
  const groupMap = new Map();

  for (const tx of rows) {
    const entityKey = extractCleanEntityKey(tx.description);
    if (!groupMap.has(entityKey)) {
      groupMap.set(entityKey, {
        entityKey,
        sampleDescription: tx.description,
        count: 0,
        totalAmount: 0,
        impactAmount: 0,
        firstDate: tx.date,
        lastDate: tx.date,
        transactionIds: []
      });
    }

    const group = groupMap.get(entityKey);
    group.count += 1;
    group.totalAmount += tx.amount;
    group.impactAmount += Math.abs(tx.amount);
    if (tx.date < group.firstDate) group.firstDate = tx.date;
    if (tx.date > group.lastDate) group.lastDate = tx.date;
    group.transactionIds.push(tx.id);
  }

  const groups = Array.from(groupMap.values()).sort(
    (a, b) => b.count - a.count || Math.abs(b.totalAmount) - Math.abs(a.totalAmount)
  );

  return {
    totalUncategorized: rows.length,
    groups
  };
}

export function deleteTransaction(id) {
  const existing = getTransactionById(id);
  const db = getDatabase();
  const tagIds = db
    .prepare('SELECT tag_id FROM transaction_tags WHERE transaction_id = ?')
    .all(id).map((r) => r.tag_id);
  const refs = snapshotTransactionRefs(db, [id]);
  transactionRepo.remove(id);
  logAudit('TRANSACTION_DELETE', 'transaction', id, {
    snapshot: { ...existing, tag_ids: tagIds, refs }
  });
  return { deleted: true, undoable: true };
}