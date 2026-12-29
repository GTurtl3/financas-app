// Imports
import { getDatabase } from '../db/database.js';
import * as transactionRepo from '../repositories/transactionRepository.js';
import * as categoryRepo from '../repositories/categoryRepository.js';
import * as personRepo from '../repositories/personRepository.js';
import * as tagRepo from '../repositories/tagRepository.js';
import * as tagService from './tagService.js';
import { logAudit } from './auditService.js';
import { captureAfterState } from './auditSnapshot.js';
import { descriptionKind, isChannelKey, merchantKey, opaqueGroupKey } from '../utils/merchant.js';
import { restoreTransactionRefs, snapshotTransactionRefs } from '../utils/transactionRefs.js';
import {
  createHttpError,
  requireEnum,
  requireNonEmptyString,
  optionalId,
  optionalString,
  requireIdArray,
  requirePlainObject,
  requirePositiveInteger,
  requireValidDate
} from '../utils/validation.js';

export {
  previewInternalTransferPairs,
  autoLinkTransferPairs,
  undoAutoLinkTransfers
} from './transaction/transfers.js';
import {
  TRANSACTION_TYPES,
  assertRelationsExist,
  parseOptionalId,
  validateCreatePayload,
  validateUpdatePayload
} from './transaction/validation.js';

// Variables
const ALLOWED_SORT_BY = ['date', 'description', 'amount', 'account', 'category', 'type'];
const ALLOWED_SORT_DIR = ['asc', 'desc'];

// Helper Methods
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

// Sem entidade identificável: decompõe por tipo de movimento para o
// utilizador ver onde está o volume; continua não decidível em grupo.
const OPAQUE_KIND_LABELS = {
  PURCHASE: 'COMPRA', TRANSFER_TEXT: 'TRF', PAYMENT: 'PAGAMENTO',
  CASH_WITHDRAWAL: 'LEVANTAMENTO', OTHER: 'OUTRO'
};
function extractCleanEntityKey(description) {
  return merchantKey(description) || opaqueGroupKey(description)
    || `OUTROS (${OPAQUE_KIND_LABELS[descriptionKind(description)] || 'OUTRO'})`;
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

export function getUncategorizedGroups() {
  const rows = transactionRepo.findUncategorizedForGrouping();
  // Canal sem subcomerciante (PAYPAL EUROPE) nunca se categoriza inteiro:
  // só clusters de montante exato repetido (≥3, típico de subscrição)
  // são decidíveis, um a um; o resto fica por rever à mão.
  const channelAmounts = new Map();
  for (const tx of rows) {
    const key = extractCleanEntityKey(tx.description);
    if (!isChannelKey(key)) continue;
    const amountKey = `${key}|${tx.amount}`;
    channelAmounts.set(amountKey, (channelAmounts.get(amountKey) || 0) + 1);
  }
  const groupMap = new Map();

  for (const tx of rows) {
    const baseKey = extractCleanEntityKey(tx.description);
    const isChannel = isChannelKey(baseKey);
    const isCluster = isChannel && channelAmounts.get(`${baseKey}|${tx.amount}`) >= 3;
    const entityKey = isCluster ? `${baseKey} (${tx.amount})` : baseKey;
    if (!groupMap.has(entityKey)) {
      groupMap.set(entityKey, {
        entityKey,
        // Opaco/canal inteiro nunca decidível; cluster de canal e
        // OPACO com entidade são decidíveis manualmente.
        decidable: isCluster || (!entityKey.startsWith('OUTROS') && !isChannel),
        isChannel,
        isChannelCluster: isCluster,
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