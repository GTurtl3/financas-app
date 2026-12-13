// Imports
import { getDatabase } from '../db/database.js';

// Helper Methods
function buildFilterClause(filters) {
  const conditions = [];
  const params = [];

  if (filters.personId) {
    conditions.push('d.person_id = ?');
    params.push(filters.personId);
  }
  if (filters.status) {
    conditions.push('d.status = ?');
    params.push(filters.status);
  }
  if (filters.direction) {
    conditions.push('d.direction = ?');
    params.push(filters.direction);
  }
  if (filters.transactionId) {
    conditions.push('d.transaction_id = ?');
    params.push(filters.transactionId);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return { whereClause, params };
}

// Main Logic
export function findAll(filters = {}) {
  const db = getDatabase();
  const { whereClause, params } = buildFilterClause(filters);

  return db.prepare(`
    SELECT
      d.*,
      p.name AS person_name,
      t.description AS transaction_description,
      t.amount AS transaction_amount,
      COALESCE(SUM(s.amount), 0) AS settled_amount
    FROM debts d
    JOIN people p ON p.id = d.person_id
    LEFT JOIN transactions t ON t.id = d.transaction_id
    LEFT JOIN debt_settlements s ON s.debt_id = d.id
    ${whereClause}
    GROUP BY d.id
    ORDER BY d.date DESC, d.id DESC
  `).all(...params);
}

export function findById(id) {
  const db = getDatabase();
  return db.prepare(`
    SELECT
      d.*,
      p.name AS person_name,
      COALESCE(SUM(s.amount), 0) AS settled_amount
    FROM debts d
    JOIN people p ON p.id = d.person_id
    LEFT JOIN debt_settlements s ON s.debt_id = d.id
    WHERE d.id = ?
    GROUP BY d.id
  `).get(id);
}

export function sumForTransaction(transactionId) {
  const db = getDatabase();
  const row = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total
    FROM debts
    WHERE transaction_id = ?
  `).get(transactionId);
  return row.total;
}

export function create({ person_id, transaction_id, direction, amount, description, date }) {
  const db = getDatabase();
  const result = db.prepare(`
    INSERT INTO debts (person_id, transaction_id, direction, amount, description, date)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(person_id, transaction_id ?? null, direction, amount, description, date);

  return findById(result.lastInsertRowid);
}

export function update(id, { direction, amount, description, date }) {
  const db = getDatabase();
  db.prepare(`
    UPDATE debts
    SET direction = ?, amount = ?, description = ?, date = ?
    WHERE id = ?
  `).run(direction, amount, description, date, id);

  return findById(id);
}

export function updateStatus(id, status) {
  const db = getDatabase();
  db.prepare('UPDATE debts SET status = ? WHERE id = ?').run(status, id);
}

export function remove(id) {
  const db = getDatabase();
  return db.prepare('DELETE FROM debts WHERE id = ?').run(id);
}