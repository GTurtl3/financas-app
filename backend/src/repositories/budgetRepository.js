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

// Gasto por moeda do mês (o orçamento é EUR; outras moedas vão à parte).
export function spentByCurrencyInMonth({ categoryId = null, tagId = null, month }) {
  const db = getDatabase();
  const from = `${month}-01`;
  const [y, m] = month.split('-').map(Number);
  const to = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  const joinTags = tagId ? 'JOIN transaction_tags tt ON tt.transaction_id = t.id' : '';
  const filter = categoryId ? 't.category_id = ?' : 'tt.tag_id = ?';
  const rows = db.prepare(`
    SELECT COALESCE(a.currency, 'EUR') AS currency,
      COALESCE(SUM(CASE WHEN t.type IN ('EXPENSE', 'REFUND') THEN -t.amount ELSE 0 END), 0) AS spent
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    ${joinTags}
    WHERE ${filter} AND t.date >= ? AND t.date < ? AND t.type IN ('EXPENSE', 'REFUND')
    GROUP BY a.currency
  `).all(categoryId || tagId, from, to);
  const totals = {};
  for (const row of rows) totals[String(row.currency).toUpperCase()] = row.spent;
  return totals;
}

// Gasto líquido do mês em EUR: despesas menos reembolsos, cêntimos positivos
export function spentInMonth({ categoryId = null, tagId = null, month }) {
  return spentByCurrencyInMonth({ categoryId, tagId, month }).EUR || 0;
}

