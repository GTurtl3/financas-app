// Imports
import { getDatabase } from '../db/database.js';

// Saldo atual: com saldo de extrato, é esse saldo mais os movimentos
// posteriores à data do extrato (os anteriores já estão nele; somá-los
// outra vez duplicava). Sem data do extrato (legado), fica o saldo do
// extrato. A diferença/reconciliação compara só até à data do extrato.
const BALANCE_SELECT = `
      a.*,
      (a.initial_balance + COALESCE(SUM(t.amount), 0)) AS computed_balance,
      CASE
        WHEN a.statement_balance IS NULL
          THEN a.initial_balance + COALESCE(SUM(t.amount), 0)
        WHEN a.statement_balance_date IS NULL THEN a.statement_balance + COALESCE(SUM(
          CASE WHEN a.statement_balance_max_tx_id IS NOT NULL
            AND t.id > a.statement_balance_max_tx_id THEN t.amount ELSE 0 END), 0)
        ELSE a.statement_balance + COALESCE(SUM(
          CASE WHEN t.date > a.statement_balance_date
            OR (a.statement_balance_max_tx_id IS NOT NULL
              AND t.id > a.statement_balance_max_tx_id) THEN t.amount ELSE 0 END), 0)
      END AS current_balance,
      CASE WHEN a.statement_balance IS NULL THEN NULL
        ELSE (a.initial_balance + COALESCE(SUM(
          CASE WHEN a.statement_balance_date IS NULL OR t.date <= a.statement_balance_date
            THEN t.amount ELSE 0 END), 0)) - a.statement_balance END AS balance_difference,
      CASE WHEN a.statement_balance IS NOT NULL
        AND (a.initial_balance + COALESCE(SUM(
          CASE WHEN a.statement_balance_date IS NULL OR t.date <= a.statement_balance_date
            THEN t.amount ELSE 0 END), 0)) = a.statement_balance THEN 1 ELSE 0 END AS is_reconciled`;

// Main Logic
export function findAllWithBalance() {
  const db = getDatabase();
  return db.prepare(`
    SELECT ${BALANCE_SELECT}
    FROM accounts a
    LEFT JOIN transactions t ON t.account_id = a.id
    GROUP BY a.id
    ORDER BY a.id ASC
  `).all();
}

export function findByIdWithBalance(id) {
  const db = getDatabase();
  return db.prepare(`
    SELECT ${BALANCE_SELECT}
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
export function recordStatementBalance(id, balance, date) {
  const db = getDatabase();
  // Só avança: extrato antigo reimportado não substitui saldo mais recente.
  return db.prepare(`UPDATE accounts SET statement_balance = ?, statement_balance_date = ?,
      statement_balance_max_tx_id = (SELECT COALESCE(MAX(id), 0) FROM transactions WHERE account_id = ?)
    WHERE id = ? AND (statement_balance_date IS NULL OR statement_balance_date <= ?)`)
    .run(balance, date, id, id, date);
}
