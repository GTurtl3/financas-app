// Imports
import { getDatabase } from '../db/database.js';

// Helper Methods
const BUDGET_SELECT = `
  SELECT b.*, c.name AS category_name, t.name AS tag_name, t.color AS tag_color
  FROM budgets b
  LEFT JOIN categories c ON c.id = b.category_id
  LEFT JOIN tags t ON t.id = b.tag_id
`;

// Main Logic
export function findAll() {
  return getDatabase().prepare(`${BUDGET_SELECT} ORDER BY b.id ASC`).all();
}

export function findById(id) {
  return getDatabase().prepare(`${BUDGET_SELECT} WHERE b.id = ?`).get(id);
}

export function findByCategoryId(categoryId) {
  return getDatabase().prepare('SELECT * FROM budgets WHERE category_id = ?').get(categoryId);
}

export function findByTagId(tagId) {
  return getDatabase().prepare('SELECT * FROM budgets WHERE tag_id = ?').get(tagId);
}

export function create(data) {
  const db = getDatabase();
  const res = db.prepare(`
    INSERT INTO budgets (category_id, tag_id, monthly_limit, rollover_enabled)
    VALUES (?, ?, ?, ?)
  `).run(data.category_id, data.tag_id, data.monthly_limit, data.rollover_enabled);
  return findById(res.lastInsertRowid);
}

export function update(id, data) {
  getDatabase().prepare(`
    UPDATE budgets SET category_id = ?, tag_id = ?, monthly_limit = ?, rollover_enabled = ?
    WHERE id = ?
  `).run(data.category_id, data.tag_id, data.monthly_limit, data.rollover_enabled, id);
  return findById(id);
}

export function remove(id) {
  getDatabase().prepare('DELETE FROM budgets WHERE id = ?').run(id);
}

// Gasto líquido do mês: despesas menos reembolsos, em cêntimos positivos
export function spentInMonth({ categoryId = null, tagId = null, month }) {
  const db = getDatabase();
  const from = `${month}-01`;
  const [y, m] = month.split('-').map(Number);
  const to = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);

  if (categoryId) {
    const row = db.prepare(`
      SELECT COALESCE(SUM(CASE
        WHEN type = 'EXPENSE' THEN -amount
        WHEN type = 'REFUND' THEN -amount
        ELSE 0 END), 0) AS spent
      FROM transactions
      WHERE category_id = ? AND date >= ? AND date < ?
        AND type IN ('EXPENSE', 'REFUND')
    `).get(categoryId, from, to);
    return row.spent;
  }

  const row = db.prepare(`
    SELECT COALESCE(SUM(CASE
      WHEN t.type = 'EXPENSE' THEN -t.amount
      WHEN t.type = 'REFUND' THEN -t.amount
      ELSE 0 END), 0) AS spent
    FROM transactions t
    JOIN transaction_tags tt ON tt.transaction_id = t.id
    WHERE tt.tag_id = ? AND t.date >= ? AND t.date < ?
      AND t.type IN ('EXPENSE', 'REFUND')
  `).get(tagId, from, to);
  return row.spent;
}
