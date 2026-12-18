// Imports
import { getDatabase } from '../db/database.js';

// Main Logic
export function findAllWithBalance() {
  const db = getDatabase();
  return db.prepare(`
    SELECT
      a.*,
      (a.initial_balance + COALESCE(SUM(t.amount), 0)) AS current_balance
    FROM accounts a
    LEFT JOIN transactions t ON t.account_id = a.id
    GROUP BY a.id
    ORDER BY a.id ASC
  `).all();
}

export function findByIdWithBalance(id) {
  const db = getDatabase();
  return db.prepare(`
    SELECT
      a.*,
      (a.initial_balance + COALESCE(SUM(t.amount), 0)) AS current_balance
    FROM accounts a
    LEFT JOIN transactions t ON t.account_id = a.id
    WHERE a.id = ?
    GROUP BY a.id
  `).get(id);
}

export function findById(id) {
  const db = getDatabase();
  return db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
}

export function create({ name, type, parser_type, initial_balance, currency = 'EUR' }) {
  const db = getDatabase();
  const result = db.prepare(`
    INSERT INTO accounts (name, type, parser_type, initial_balance, currency)
    VALUES (?, ?, ?, ?, ?)
  `).run(name, type, parser_type, initial_balance, currency);

  return findByIdWithBalance(result.lastInsertRowid);
}

export function update(id, { name, type, parser_type, initial_balance, is_active, currency = 'EUR' }) {
  const db = getDatabase();
  db.prepare(`
    UPDATE accounts
    SET name = ?, type = ?, parser_type = ?, initial_balance = ?, is_active = ?, currency = ?
    WHERE id = ?
  `).run(name, type, parser_type, initial_balance, is_active, currency, id);

  return findByIdWithBalance(id);
}

export function countTransactions(accountId) {
  const db = getDatabase();
  const row = db.prepare('SELECT COUNT(*) AS total FROM transactions WHERE account_id = ?').get(accountId);
  return row.total;
}

export function remove(id) {
  const db = getDatabase();
  return db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
}

export function findActiveCashAccount() {
  const db = getDatabase();
  return db.prepare(`
    SELECT * FROM accounts
    WHERE type = 'CASH' AND is_active = 1
    ORDER BY id ASC
    LIMIT 1
  `).get();
}