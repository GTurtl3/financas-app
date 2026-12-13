// Imports
import { getDatabase } from '../db/database.js';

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

// Main Logic
export function findTransactionsForStats(filters = {}) {
  const db = getDatabase();
  const { whereClause, params } = buildStatsWhereClause(filters);

  return db.prepare(`
    SELECT
      t.id,
      t.account_id,
      t.category_id,
      t.date,
      t.amount,
      t.type,
      t.linked_transaction_id,
      c.name AS category_name,
      c.color AS category_color,
      lt.category_id AS linked_category_id,
      lc.name AS linked_category_name,
      lc.color AS linked_category_color,
      COALESCE((
        SELECT SUM(d.amount)
        FROM debts d
        WHERE d.transaction_id = t.id AND d.direction = 'OWED_TO_ME'
      ), 0) AS owed_to_me_split
    FROM transactions t
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN transactions lt ON lt.id = t.linked_transaction_id
    LEFT JOIN categories lc ON lc.id = lt.category_id
    ${whereClause}
    ORDER BY t.date ASC, t.id ASC
  `).all(...params);
}

export function findRecentTransactions(limit = 8) {
  const db = getDatabase();
  return db.prepare(`
    SELECT
      t.*,
      a.name AS account_name,
      c.name AS category_name,
      c.color AS category_color
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    ORDER BY t.date DESC, t.id DESC
    LIMIT ?
  `).all(limit);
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