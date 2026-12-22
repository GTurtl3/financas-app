// Imports
import { getDatabase } from '../db/database.js';
import * as tagRepo from './tagRepository.js';

// Helper Methods
function buildStatsWhereClause({ startDate, endDate, accountIds }) {
  const conditions = [`t.type != 'TRANSFER'`];
  const params = [];

  if (startDate) {
    conditions.push('t.date >= ?');
    params.push(startDate);
  }
  if (endDate) {
    conditions.push('t.date <= ?');
    params.push(endDate);
  }
  if (Array.isArray(accountIds) && accountIds.length > 0) {
    const placeholders = accountIds.map(() => '?').join(', ');
    conditions.push(`t.account_id IN (${placeholders})`);
    params.push(...accountIds);
  }

  return {
    whereClause: `WHERE ${conditions.join(' AND ')}`,
    params
  };
}

// Helper Methods
function hydrateTagsInChunks(rows, chunkSize = 500) {
  if (rows.length === 0) return rows;
  const fullMap = new Map();

  for (let i = 0; i < rows.length; i += chunkSize) {
    const ids = rows.slice(i, i + chunkSize).map((r) => r.id);
    const chunkMap = tagRepo.findTagsForTransactions(ids);
    for (const [txId, tags] of chunkMap.entries()) {
      fullMap.set(txId, tags);
    }
  }

  return rows.map((row) => ({ ...row, tags: fullMap.get(row.id) || [] }));
}

// Main Logic
export function findTransactionsForStats(filters = {}, { includeTags = true } = {}) {
  const db = getDatabase();
  const { whereClause, params } = buildStatsWhereClause(filters);

  const rows = db.prepare(`
    SELECT
      t.id,
      t.account_id,
      t.category_id,
      t.person_id,
      t.date,
      t.amount,
      t.type,
      t.description,
      t.linked_transaction_id,
      COALESCE(a.currency, 'EUR') AS account_currency,
      c.name AS category_name,
      c.color AS category_color,
      c.type AS category_type,
      p.name AS person_name,
      p.type AS person_type,
      lt.category_id AS linked_category_id,
      lc.name AS linked_category_name,
      lc.color AS linked_category_color,
      lc.type AS linked_category_type,
      COALESCE((
        SELECT SUM(d.amount)
        FROM debts d
        WHERE d.transaction_id = t.id AND d.direction = 'OWED_TO_ME'
      ), 0) AS owed_to_me_split
    FROM transactions t
    LEFT JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN people p ON p.id = t.person_id
    LEFT JOIN transactions lt ON lt.id = t.linked_transaction_id
    LEFT JOIN categories lc ON lc.id = lt.category_id
    ${whereClause}
    ORDER BY t.date ASC, t.id ASC
  `).all(...params);

  return includeTags ? hydrateTagsInChunks(rows) : rows;
}

export function findRecentTransactions(limit = 8) {
  const db = getDatabase();
  const rows = db.prepare(`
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
    ORDER BY t.date DESC, t.id DESC
    LIMIT ?
  `).all(limit);

  return hydrateTagsInChunks(rows);
}

export function countUncategorizedTransactions() {
  const db = getDatabase();
  const row = db.prepare(`
    SELECT COUNT(*) AS total
    FROM transactions
    WHERE category_id IS NULL
      AND type IN ('EXPENSE', 'INCOME')
  `).get();
  return row.total;
}

export function findAvailableYears() {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT DISTINCT CAST(substr(date, 1, 4) AS INTEGER) AS year
    FROM transactions
    WHERE length(date) >= 4
    ORDER BY year DESC
  `).all();

  return rows
    .map((r) => r.year)
    .filter((y) => Number.isInteger(y) && y > 1900);
}
// Transferências excluídas das estatísticas, para auditoria/reconciliação.
export function findTransfersForAudit({ startDate, endDate, accountIds } = {}) {
  const db = getDatabase();
  const conditions = [`t.type = 'TRANSFER'`];
  const params = [];
  if (startDate) { conditions.push('t.date >= ?'); params.push(startDate); }
  if (endDate) { conditions.push('t.date <= ?'); params.push(endDate); }
  if (Array.isArray(accountIds) && accountIds.length > 0) {
    conditions.push(`t.account_id IN (${accountIds.map(() => '?').join(', ')})`);
    params.push(...accountIds);
  }
  return db.prepare(`SELECT t.id, t.account_id, t.date, t.amount, t.type, t.description,
      COALESCE(a.currency, 'EUR') AS account_currency
    FROM transactions t LEFT JOIN accounts a ON a.id = t.account_id
    WHERE ${conditions.join(' AND ')} ORDER BY t.date ASC, t.id ASC`).all(...params);
}
