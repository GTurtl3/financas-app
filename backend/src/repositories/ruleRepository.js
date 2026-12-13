// Imports
import { getDatabase } from '../db/database.js';

// Main Logic
export function findAll() {
  const db = getDatabase();
  return db.prepare(`
    SELECT
      r.*,
      c.name AS category_name,
      c.color AS category_color,
      a.name AS account_name
    FROM categorization_rules r
    LEFT JOIN categories c ON c.id = r.category_id
    LEFT JOIN accounts a ON a.id = r.account_id
    ORDER BY r.priority ASC, r.id ASC
  `).all();
}

export function findActive() {
  const db = getDatabase();
  return db.prepare(`
    SELECT * FROM categorization_rules
    WHERE is_active = 1
    ORDER BY priority ASC, id ASC
  `).all();
}

export function findById(id) {
  const db = getDatabase();
  return db.prepare('SELECT * FROM categorization_rules WHERE id = ?').get(id);
}

export function create({ keyword, match_type, category_id, auto_type, account_id, priority, is_active }) {
  const db = getDatabase();
  const result = db.prepare(`
    INSERT INTO categorization_rules (keyword, match_type, category_id, auto_type, account_id, priority, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(keyword, match_type, category_id, auto_type, account_id, priority, is_active);

  return findById(result.lastInsertRowid);
}

export function update(id, { keyword, match_type, category_id, auto_type, account_id, priority, is_active }) {
  const db = getDatabase();
  db.prepare(`
    UPDATE categorization_rules
    SET keyword = ?, match_type = ?, category_id = ?, auto_type = ?, account_id = ?, priority = ?, is_active = ?
    WHERE id = ?
  `).run(keyword, match_type, category_id, auto_type, account_id, priority, is_active, id);

  return findById(id);
}

export function remove(id) {
  const db = getDatabase();
  return db.prepare('DELETE FROM categorization_rules WHERE id = ?').run(id);
}