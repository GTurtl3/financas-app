// Imports
import { getDatabase } from '../db/database.js';
import * as tagRepo from './tagRepository.js';
import { extractPaymentMethod, normalizedKey } from '../utils/merchant.js';

// updated_at com milissegundos: segundos empatavam edições no mesmo
// instante e o undo não detetava a edição posterior.
export const NOW_MS = "strftime('%Y-%m-%d %H:%M:%f', 'now')";

// Variables
// Whitelist de ordenação: a chave vem do cliente, a expressão SQL nunca.
const SORT_COLUMN_MAP = {
  date: 't.date',
  description: 'LOWER(t.description)',
  amount: 't.amount',
  account: 'LOWER(a.name)',
  category: 'LOWER(c.name)',
  type: 't.type'
};

// Helper Methods
function buildOrderByClause(sortBy, sortDir) {
  const column = SORT_COLUMN_MAP[sortBy];
  if (!column) {
    return 'ORDER BY t.date DESC, t.id DESC';
  }
  const direction = String(sortDir || '').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  if (sortBy === 'account' || sortBy === 'category' || sortBy === 'type') {
    // Sem categoria fica sempre no fim; dentro do grupo, mais recentes primeiro.
    const nullsLast = sortBy === 'category' ? '(c.name IS NULL) ASC, ' : '';
    return `ORDER BY ${nullsLast}${column} ${direction}, t.date DESC, t.id DESC`;
  }
  return `ORDER BY ${column} ${direction}, t.id ${direction}`;
}

function buildFilterClause(filters) {
  const conditions = [];
  const params = [];

  if (filters.accountId) {
    conditions.push('t.account_id = ?');
    params.push(filters.accountId);
  }
  if (filters.categoryId) {
    conditions.push('t.category_id = ?');
    params.push(filters.categoryId);
  }
  if (filters.personId) {
    conditions.push('t.person_id = ?');
    params.push(filters.personId);
  }
  if (filters.tagId) {
    conditions.push('EXISTS (SELECT 1 FROM transaction_tags tt WHERE tt.transaction_id = t.id AND tt.tag_id = ?)');
    params.push(filters.tagId);
  }
  if (filters.type) {
    conditions.push('t.type = ?');
    params.push(filters.type);
  }
  if (filters.startDate) {
    conditions.push('t.date >= ?');
    params.push(filters.startDate);
  }
  if (filters.endDate) {
    conditions.push('t.date <= ?');
    params.push(filters.endDate);
  }
  if (filters.uncategorized === true) {
    conditions.push('t.category_id IS NULL AND t.type NOT IN (\'TRANSFER\', \'DEBT_SETTLEMENT\')');
  }
  if (filters.search) {
    // Sem acentos, com %/_ escapados, e também por conta/categoria/pessoa/tag.
    const term = `%${String(filters.search).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\\%_]/g, '\\$&')}%`;
    conditions.push(`(
      unaccent_lower(t.description) LIKE ? ESCAPE '\\'
      OR unaccent_lower(t.notes) LIKE ? ESCAPE '\\'
      OR unaccent_lower(a.name) LIKE ? ESCAPE '\\'
      OR unaccent_lower(c.name) LIKE ? ESCAPE '\\'
      OR unaccent_lower(p.name) LIKE ? ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM transaction_tags tt JOIN tags tg ON tg.id = tt.tag_id
                 WHERE tt.transaction_id = t.id AND unaccent_lower(tg.name) LIKE ? ESCAPE '\\')
    )`);
    params.push(term, term, term, term, term, term);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return { whereClause, params };
}

// Main Logic
export function findAll(filters = {}, { limit = 50, offset = 0, sortBy = 'date', sortDir = 'desc' } = {}) {
  const db = getDatabase();
  const { whereClause, params } = buildFilterClause(filters);
  const orderByClause = buildOrderByClause(sortBy, sortDir);

  const items = db.prepare(`
    SELECT
      t.*,
      a.name AS account_name,
      c.name AS category_name,
      c.color AS category_color,
      p.name AS person_name
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN people p ON p.id = t.person_id
    ${whereClause}
    ${orderByClause}
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  const countRow = db.prepare(`
    SELECT
      COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN t.amount > 0 AND t.type != 'TRANSFER' THEN t.amount ELSE 0 END), 0) AS income,
      COALESCE(SUM(CASE WHEN t.amount < 0 AND t.type != 'TRANSFER' THEN -t.amount ELSE 0 END), 0) AS expense
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN people p ON p.id = t.person_id
    ${whereClause}
  `).get(...params);

  const tagMap = tagRepo.findTagsForTransactions(items.map((tx) => tx.id));
  const hydratedItems = items.map((tx) => ({ ...tx, tags: tagMap.get(tx.id) || [] }));

  return { items: hydratedItems, total: countRow.total, summary: { income: countRow.income, expense: countRow.expense, net: countRow.income - countRow.expense } };
}

export function findIdsByFilters(filters = {}) {
  const db = getDatabase();
  const { whereClause, params } = buildFilterClause(filters);
  return db.prepare(`SELECT t.id FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN people p ON p.id = t.person_id
    ${whereClause} ORDER BY t.id ASC`).all(...params).map((r) => r.id);
}

export function findById(id) {
  const db = getDatabase();
  const tx = db.prepare(`
    SELECT
      t.*,
      a.name AS account_name,
      c.name AS category_name,
      c.color AS category_color,
      p.name AS person_name
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN people p ON p.id = t.person_id
    WHERE t.id = ?
  `).get(id);

  if (!tx) return null;
  const tagMap = tagRepo.findTagsForTransactions([tx.id]);
  return { ...tx, tags: tagMap.get(tx.id) || [] };
}

export function findByPersonId(personId) {
  const db = getDatabase();
  const items = db.prepare(`
    SELECT
      t.*,
      a.name AS account_name,
      c.name AS category_name,
      c.color AS category_color
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    WHERE t.person_id = ?
    ORDER BY t.date DESC, t.id DESC
  `).all(personId);

  const tagMap = tagRepo.findTagsForTransactions(items.map((tx) => tx.id));
  return items.map((tx) => ({ ...tx, tags: tagMap.get(tx.id) || [] }));
}

export function findTransactionsWithoutPerson() {
  const db = getDatabase();
  return db.prepare(`
    SELECT id, description
    FROM transactions
    WHERE person_id IS NULL
    ORDER BY id DESC
  `).all();
}

export function findLinkableTransactions({ search = '', limit = 100, offset = 0 } = {}) {
  const db = getDatabase();
  if (search) {
    const term = `%${String(search).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\\%_]/g, '\\$&')}%`;
    return db.prepare(`
      SELECT
        t.*,
        a.name AS account_name,
        c.name AS category_name
      FROM transactions t
      JOIN accounts a ON a.id = t.account_id
      LEFT JOIN categories c ON c.id = t.category_id
      WHERE t.person_id IS NULL
        AND (unaccent_lower(t.description) LIKE ? ESCAPE '\\' OR unaccent_lower(t.notes) LIKE ? ESCAPE '\\')
      ORDER BY t.date DESC, t.id DESC
      LIMIT ? OFFSET ?
    `).all(term, term, limit, offset);
  }

  return db.prepare(`
    SELECT
      t.*,
      a.name AS account_name,
      c.name AS category_name
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    WHERE t.person_id IS NULL
    ORDER BY t.date DESC, t.id DESC
    LIMIT ? OFFSET ?
  `).all(limit, offset);
}

export function assignPersonToTransactions(personId, transactionIds) {
  const db = getDatabase();
  const stmt = db.prepare(`UPDATE transactions SET person_id = ?, updated_at = ${NOW_MS} WHERE id = ?`);

  const runAssign = db.transaction(() => {
    let linkedCount = 0;
    for (const txId of transactionIds) {
      const res = stmt.run(personId, txId);
      linkedCount += res.changes;
    }
    return linkedCount;
  });

  return { linkedCount: runAssign() };
}

export function findUncategorized() {
  const db = getDatabase();
  return db.prepare(`
    SELECT * FROM transactions
    WHERE category_id IS NULL AND is_locked = 0 AND type IN ('EXPENSE', 'INCOME')
  `).all();
}

export function findUncategorizedForGrouping() {
  const db = getDatabase();
  return db.prepare(`
    SELECT id, description, amount, date
    FROM transactions
    WHERE category_id IS NULL
      AND type NOT IN ('TRANSFER', 'REFUND', 'DEBT_SETTLEMENT')
    ORDER BY date DESC, id DESC
  `).all();
}

export function findByExternalHash(accountId, externalHash) {
  const db = getDatabase();
  return db.prepare(`
    SELECT * FROM transactions
    WHERE account_id = ? AND external_hash = ?
    LIMIT 1
  `).get(accountId, externalHash);
}

export function getMaxTransactionId() {
  const db = getDatabase();
  const row = db.prepare('SELECT COALESCE(MAX(id), 0) AS maxId FROM transactions').get();
  return row.maxId;
}

export function findSimilarCandidates(accountId, amount, date, maxExistingId, limit = 5) {
  const db = getDatabase();
  return db.prepare(`
    SELECT * FROM transactions
    WHERE id <= ?
      AND account_id = ?
      AND amount = ?
      AND date BETWEEN date(?, '-2 days') AND date(?, '+2 days')
    ORDER BY ABS(julianday(date) - julianday(?)) ASC
    LIMIT ?
  `).all(maxExistingId, accountId, amount, date, date, date, limit);
}

export function accountBalance(accountId) {
  const db = getDatabase();
  const account = db.prepare('SELECT initial_balance FROM accounts WHERE id = ?').get(accountId);
  const movements = db.prepare(
    'SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE account_id = ?'
  ).get(accountId).total;
  return (account?.initial_balance || 0) + movements;
}

export function findSimilarMovement(accountId, amount, date, maxExistingId) {
  const db = getDatabase();
  return db.prepare(`
    SELECT * FROM transactions
    WHERE id <= ?
      AND account_id = ?
      AND amount = ?
      AND date BETWEEN date(?, '-2 days') AND date(?, '+2 days')
    ORDER BY ABS(julianday(date) - julianday(?)) ASC
    LIMIT 1
  `).get(maxExistingId, accountId, amount, date, date, date);
}

export function findUnlinkedSettlementCandidates(limit = 300, offset = 0, personId = null) {
  const db = getDatabase();
  // Só movimentos que o acerto aceita: pares ligados (TRANSFER/REFUND),
  // acertos já registados e movimentos de outra pessoa ficavam sugeridos
  // e faziam o lote inteiro falhar sem associar nenhum.
  return db.prepare(`
    SELECT t.*, a.name AS account_name
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    WHERE t.type NOT IN ('TRANSFER', 'REFUND', 'DEBT_SETTLEMENT')
      AND t.linked_transaction_id IS NULL
      AND (t.person_id IS NULL OR t.person_id = ?)
      AND t.id NOT IN (
        SELECT transaction_id FROM debt_settlements WHERE transaction_id IS NOT NULL
      )
    ORDER BY t.date DESC, t.id DESC
    LIMIT ? OFFSET ?
  `).all(personId, limit, offset);
}

export function findAutoLinkTransferCandidates() {
  const db = getDatabase();
  return db.prepare(`
    SELECT t.*, a.name AS account_name
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    WHERE t.linked_transaction_id IS NULL
      AND t.type NOT IN ('REFUND', 'DEBT_SETTLEMENT')
      AND t.id NOT IN (
        SELECT transaction_id FROM debt_settlements WHERE transaction_id IS NOT NULL
      )
    ORDER BY t.date ASC, t.id ASC
  `).all();
}

export function create(data) {
  const db = getDatabase();
  const result = db.prepare(`
    INSERT INTO transactions (
      account_id, category_id, person_id, date, amount, description,
      notes, type, linked_transaction_id, external_hash, source,
      payment_method, normalized_key, classification_source, is_locked,
      review_status, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${NOW_MS})
  `).run(
    data.account_id,
    data.category_id ?? null,
    data.person_id ?? null,
    data.date,
    data.amount,
    data.description,
    data.notes ?? null,
    data.type,
    data.linked_transaction_id ?? null,
    data.external_hash ?? null,
    data.source ?? 'MANUAL',
    extractPaymentMethod(data.description),
    normalizedKey(data.description),
    data.classification_source
      ?? (data.category_id ? 'manual' : 'unclassified'),
    data.is_locked ? 1 : 0,
    data.review_status ?? (data.category_id ? 'ok' : 'needs_review')
  );

  return findById(result.lastInsertRowid);
}

export function update(id, data) {
  const db = getDatabase();
  // Edição manual de classificação bloqueia contra regras/auto-organize.
  const lockClause = data.lock_classification
    ? `, is_locked = 1, classification_source = 'manual',
        review_status = CASE WHEN ? IS NULL THEN 'needs_review' ELSE 'ok' END`
    : '';
  const params = [
    data.account_id,
    data.category_id,
    data.person_id ?? null,
    data.date,
    data.amount,
    data.description,
    data.notes,
    data.type,
    data.linked_transaction_id
  ];
  if (data.lock_classification) params.push(data.category_id ?? null);
  params.push(id);
  db.prepare(`
    UPDATE transactions
    SET account_id = ?, category_id = ?, person_id = ?, date = ?, amount = ?,
        description = ?, notes = ?, type = ?, linked_transaction_id = ?,
        payment_method = ?, normalized_key = ?, updated_at = ${NOW_MS}${lockClause}
    WHERE id = ?
  `).run(...params.slice(0, 9),
    extractPaymentMethod(data.description), normalizedKey(data.description),
    ...params.slice(9));

  return findById(id);
}

export function updateCategoryAndType(id, categoryId, type) {
  const db = getDatabase();
  db.prepare(`
    UPDATE transactions SET category_id = ?, type = ?,
      classification_source = 'suggestion', review_status = 'ok',
      updated_at = ${NOW_MS}
    WHERE id = ? AND category_id IS NULL AND is_locked = 0
  `).run(categoryId, type, id);
}

export function findAllForRulesApplication() {
  const db = getDatabase();
  return db.prepare(`
    SELECT id, account_id, category_id, person_id, description, type,
      is_locked, classification_source, review_status
    FROM transactions
    WHERE category_id IS NULL AND is_locked = 0
  `).all();
}

export function updateRuleTargets(id, { category_id, person_id, type }) {
  const db = getDatabase();
  db.prepare(`
    UPDATE transactions
    SET category_id = ?, person_id = ?, type = ?,
        classification_source = CASE WHEN ? IS NULL
          THEN classification_source ELSE 'rule' END,
        review_status = CASE WHEN ? IS NULL THEN review_status ELSE 'ok' END,
        updated_at = ${NOW_MS}
    WHERE id = ? AND category_id IS NULL AND is_locked = 0
  `).run(category_id, person_id, type, category_id, category_id, id);
}

export function updateType(id, type) {
  const db = getDatabase();
  db.prepare(`UPDATE transactions SET type = ?, updated_at = ${NOW_MS} WHERE id = ?`).run(type, id);
  return findById(id);
}

export function bulkUpdate(ids, fields) {
  const db = getDatabase();
  const setClauses = [];
  const baseValues = [];

  if (Object.hasOwn(fields, 'category_id')) {
    setClauses.push('category_id = ?');
    baseValues.push(fields.category_id);
  }
  if (Object.hasOwn(fields, 'type')) {
    setClauses.push('type = ?');
    baseValues.push(fields.type);
  }
  if (Object.hasOwn(fields, 'person_id')) {
    setClauses.push('person_id = ?');
    baseValues.push(fields.person_id);
  }

  // Lote manual de categoria/tipo é classificação manual: bloqueia.
  if (Object.hasOwn(fields, 'category_id') || Object.hasOwn(fields, 'type')) {
    setClauses.push("is_locked = 1", "classification_source = 'manual'");
    if (Object.hasOwn(fields, 'category_id')) {
      setClauses.push(fields.category_id === null
        ? "review_status = 'needs_review'" : "review_status = 'ok'");
    }
  }
  setClauses.push(`updated_at = ${NOW_MS}`);
  const stmt = db.prepare(`UPDATE transactions SET ${setClauses.join(', ')} WHERE id = ?`);

  const runBulk = db.transaction(() => {
    let updatedCount = 0;
    for (const id of ids) {
      const res = stmt.run(...baseValues, id);
      updatedCount += res.changes;
    }
    return updatedCount;
  });

  return { updatedCount: runBulk() };
}

export function createTransferPair({ fromAccountId, toAccountId, amount, date, description, notes }) {
  const db = getDatabase();

  const runPair = db.transaction(() => {
    const outTx = create({
      account_id: fromAccountId,
      date,
      amount: -Math.abs(amount),
      description,
      notes,
      type: 'TRANSFER',
      source: 'MANUAL'
    });

    const inTx = create({
      account_id: toAccountId,
      date,
      amount: Math.abs(amount),
      description,
      notes,
      type: 'TRANSFER',
      linked_transaction_id: outTx.id,
      source: 'MANUAL'
    });

    db.prepare(`UPDATE transactions SET linked_transaction_id = ?, updated_at = ${NOW_MS} WHERE id = ?`).run(inTx.id, outTx.id);
    return [findById(outTx.id), findById(inTx.id)];
  });

  return runPair();
}

export function linkPair(idA, idB, typeA, typeB, { manual = false } = {}) {
  const db = getDatabase();
  const lock = manual
    ? ", is_locked = 1, classification_source = 'manual'" : '';

  const runLink = db.transaction(() => {
    db.prepare(`UPDATE transactions SET linked_transaction_id = ?, type = ?, updated_at = ${NOW_MS}${lock} WHERE id = ?`).run(idB, typeA, idA);
    db.prepare(`UPDATE transactions SET linked_transaction_id = ?, type = ?, updated_at = ${NOW_MS}${lock} WHERE id = ?`).run(idA, typeB, idB);
    return [findById(idA), findById(idB)];
  });

  return runLink();
}

export function remove(id) {
  const db = getDatabase();
  return db.prepare('DELETE FROM transactions WHERE id = ?').run(id);
}