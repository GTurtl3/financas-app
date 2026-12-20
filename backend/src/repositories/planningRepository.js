// Imports
import { getDatabase } from '../db/database.js';

// Helper Methods
const RECURRING_SELECT = `
  SELECT r.*, a.name AS account_name, c.name AS category_name,
         t.name AS tag_name, p.name AS person_name
  FROM recurring_payments r
  LEFT JOIN accounts a ON a.id = r.account_id
  LEFT JOIN categories c ON c.id = r.category_id
  LEFT JOIN tags t ON t.id = r.tag_id
  LEFT JOIN people p ON p.id = r.person_id
`;

const BILL_SELECT = `
  SELECT b.*, a.name AS account_name, c.name AS category_name,
         t.name AS tag_name, p.name AS person_name, r.name AS recurring_name
  FROM bills b
  LEFT JOIN accounts a ON a.id = b.account_id
  LEFT JOIN categories c ON c.id = b.category_id
  LEFT JOIN tags t ON t.id = b.tag_id
  LEFT JOIN people p ON p.id = b.person_id
  LEFT JOIN recurring_payments r ON r.id = b.recurring_id
`;

// Main Logic — recorrentes
export function findAllRecurring() {
  return getDatabase().prepare(`${RECURRING_SELECT} ORDER BY r.is_active DESC, r.next_due_date ASC`).all();
}

export function findRecurringById(id) {
  return getDatabase().prepare(`${RECURRING_SELECT} WHERE r.id = ?`).get(id);
}

export function createRecurring(data) {
  const db = getDatabase();
  const res = db.prepare(`
    INSERT INTO recurring_payments
      (name, amount, periodicity, interval_count, next_due_date, account_id,
       category_id, tag_id, person_id, match_keywords, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.name, data.amount, data.periodicity, data.interval_count, data.next_due_date,
    data.account_id, data.category_id, data.tag_id, data.person_id,
    data.match_keywords, data.is_active
  );
  return findRecurringById(res.lastInsertRowid);
}

export function updateRecurring(id, data) {
  getDatabase().prepare(`
    UPDATE recurring_payments SET
      name = ?, amount = ?, periodicity = ?, interval_count = ?, next_due_date = ?,
      account_id = ?, category_id = ?, tag_id = ?, person_id = ?,
      match_keywords = ?, is_active = ?
    WHERE id = ?
  `).run(
    data.name, data.amount, data.periodicity, data.interval_count, data.next_due_date,
    data.account_id, data.category_id, data.tag_id, data.person_id,
    data.match_keywords, data.is_active, id
  );
  return findRecurringById(id);
}

export function advanceRecurring(id, nextDueDate, transactionId) {
  getDatabase().prepare(
    'UPDATE recurring_payments SET next_due_date = ?, last_transaction_id = ? WHERE id = ?'
  ).run(nextDueDate, transactionId, id);
  return findRecurringById(id);
}

export function removeRecurring(id) {
  getDatabase().prepare('DELETE FROM recurring_payments WHERE id = ?').run(id);
}

// Main Logic — faturas
export function findAllBills() {
  return getDatabase().prepare(`${BILL_SELECT} ORDER BY b.due_date ASC`).all();
}

export function findBillById(id) {
  return getDatabase().prepare(`${BILL_SELECT} WHERE b.id = ?`).get(id);
}

export function createBill(data) {
  const db = getDatabase();
  const res = db.prepare(`
    INSERT INTO bills
      (name, amount, due_date, status, account_id, category_id, tag_id,
       person_id, recurring_id, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.name, data.amount, data.due_date, data.status, data.account_id,
    data.category_id, data.tag_id, data.person_id, data.recurring_id, data.notes
  );
  return findBillById(res.lastInsertRowid);
}

export function updateBill(id, data) {
  getDatabase().prepare(`
    UPDATE bills SET
      name = ?, amount = ?, due_date = ?, status = ?, account_id = ?,
      category_id = ?, tag_id = ?, person_id = ?, recurring_id = ?, notes = ?
    WHERE id = ?
  `).run(
    data.name, data.amount, data.due_date, data.status, data.account_id,
    data.category_id, data.tag_id, data.person_id, data.recurring_id, data.notes, id
  );
  return findBillById(id);
}

export function markBillPaid(id, transactionId) {
  getDatabase().prepare(
    "UPDATE bills SET status = 'PAID', paid_transaction_id = ? WHERE id = ?"
  ).run(transactionId, id);
  return findBillById(id);
}

export function removeBill(id) {
  getDatabase().prepare('DELETE FROM bills WHERE id = ?').run(id);
}

// Saldo atual total (inicial + movimentos) para a previsão
export function currentTotalBalance() {
  const db = getDatabase();
  // Mesmo saldo atual das contas: extrato + movimentos posteriores à data dele.
  return db.prepare(`SELECT COALESCE(SUM(CASE
      WHEN a.statement_balance IS NULL THEN a.initial_balance + COALESCE(tx.total, 0)
      WHEN a.statement_balance_date IS NULL THEN a.statement_balance
      ELSE a.statement_balance + COALESCE(tx.after_total, 0) END), 0) AS total
    FROM accounts a
    LEFT JOIN (SELECT t.account_id, SUM(t.amount) AS total,
        SUM(CASE WHEN t.date > a2.statement_balance_date THEN t.amount ELSE 0 END) AS after_total
      FROM transactions t JOIN accounts a2 ON a2.id = t.account_id
      GROUP BY t.account_id) tx
      ON tx.account_id = a.id WHERE a.is_active = 1`).get().total;
}

// Movimentos candidatos a reconciliação (ainda não ligados a faturas pagas)
export function findReconcileCandidates(fromDate, toDate) {
  return getDatabase().prepare(`
    SELECT t.id, t.date, t.amount, t.description, t.account_id, a.name AS account_name
    FROM transactions t
    LEFT JOIN accounts a ON a.id = t.account_id
    WHERE t.date BETWEEN ? AND ?
      AND t.id NOT IN (SELECT paid_transaction_id FROM bills WHERE paid_transaction_id IS NOT NULL)
    ORDER BY t.date ASC
  `).all(fromDate, toDate);
}
