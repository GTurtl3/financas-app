// Imports
import { getDatabase } from '../db/database.js';

// Main Logic
export function findByPerson(personId) {
  const db = getDatabase();
  return db.prepare(`
    SELECT
      s.*,
      d.description AS debt_description,
      t.description AS transaction_description,
      a.name AS account_name
    FROM debt_settlements s
    LEFT JOIN debts d ON d.id = s.debt_id
    LEFT JOIN transactions t ON t.id = s.transaction_id
    LEFT JOIN accounts a ON a.id = t.account_id
    WHERE s.person_id = ?
    ORDER BY s.date DESC, s.id DESC
  `).all(personId);
}

export function findById(id) {
  const db = getDatabase();
  return db.prepare('SELECT * FROM debt_settlements WHERE id = ?').get(id);
}

export function sumForDebt(debtId) {
  const db = getDatabase();
  const row = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total
    FROM debt_settlements
    WHERE debt_id = ?
  `).get(debtId);
  return row.total;
}

export function sumAllocatedForTransaction(transactionId) {
  const db = getDatabase();
  const row = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total
    FROM debt_settlements
    WHERE transaction_id = ?
  `).get(transactionId);
  return row.total;
}

export function countForTransaction(transactionId) {
  const db = getDatabase();
  const row = db.prepare(`
    SELECT COUNT(*) AS total
    FROM debt_settlements
    WHERE transaction_id = ?
  `).get(transactionId);
  return row.total;
}

export function originalTypeForTransaction(transactionId) {
  const db = getDatabase();
  const row = db.prepare(`
    SELECT original_transaction_type AS type FROM debt_settlements
    WHERE transaction_id = ? AND original_transaction_type IS NOT NULL
      AND original_transaction_type != 'DEBT_SETTLEMENT'
    ORDER BY id ASC LIMIT 1
  `).get(transactionId);
  return row?.type || null;
}

export function countForDebt(debtId) {
  const db = getDatabase();
  return db.prepare('SELECT COUNT(*) AS total FROM debt_settlements WHERE debt_id = ?').get(debtId).total;
}

export function create(data) {
  const db = getDatabase();
  const result = db.prepare(`
    INSERT INTO debt_settlements (
      person_id, debt_id, transaction_id, direction, payment_method, amount, date, notes,
      original_transaction_type
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.person_id,
    data.debt_id ?? null,
    data.transaction_id ?? null,
    data.direction,
    data.payment_method,
    data.amount,
    data.date,
    data.notes ?? null,
    data.original_transaction_type ?? null
  );

  return findById(result.lastInsertRowid);
}

export function remove(id) {
  const db = getDatabase();
  return db.prepare('DELETE FROM debt_settlements WHERE id = ?').run(id);
}