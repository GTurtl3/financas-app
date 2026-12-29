// Imports
import { getDatabase } from '../db/database.js';
import * as tagRepo from './tagRepository.js';

// Helper Methods
function attachTagsToRules(rules) {
  if (rules.length === 0) return rules;
  const tagMap = tagRepo.findTagsForRules(rules.map((r) => r.id));
  return rules.map((r) => ({
    ...r,
    tags: tagMap.get(r.id) || []
  }));
}

// Main Logic
export function findAll() {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT
      r.*,
      c.name AS category_name,
      c.color AS category_color,
      p.name AS person_name,
      a.name AS account_name
    FROM categorization_rules r
    LEFT JOIN categories c ON c.id = r.category_id
    LEFT JOIN people p ON p.id = r.person_id
    LEFT JOIN accounts a ON a.id = r.account_id
    ORDER BY r.priority ASC, r.id ASC
  `).all();

  return attachTagsToRules(rows);
}

export function findActive() {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT * FROM categorization_rules
    WHERE is_active = 1 AND auto_apply_enabled = 1
    ORDER BY priority ASC, id ASC
  `).all();

  return attachTagsToRules(rows);
}

export function findById(id) {
  const db = getDatabase();
  const row = db.prepare(`
    SELECT
      r.*,
      c.name AS category_name,
      c.color AS category_color,
      p.name AS person_name,
      a.name AS account_name
    FROM categorization_rules r
    LEFT JOIN categories c ON c.id = r.category_id
    LEFT JOIN people p ON p.id = r.person_id
    LEFT JOIN accounts a ON a.id = r.account_id
    WHERE r.id = ?
  `).get(id);

  if (!row) return null;
  const tagMap = tagRepo.findTagsForRules([row.id]);
  return { ...row, tags: tagMap.get(row.id) || [] };
}

export function create({ keyword, match_type, category_id, person_id, auto_type, account_id, priority, is_active, tag_ids = [] }) {
  const db = getDatabase();

  const createdId = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO categorization_rules (
        keyword, match_type, category_id, person_id, auto_type, account_id, priority, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(keyword, match_type, category_id, person_id, auto_type, account_id, priority, is_active);

    const ruleId = result.lastInsertRowid;
    tagRepo.setTagsForRule(ruleId, tag_ids);
    return ruleId;
  })();

  return findById(createdId);
}

export function update(id, { keyword, match_type, category_id, person_id, auto_type, account_id, priority, is_active, tag_ids }) {
  const db = getDatabase();

  db.transaction(() => {
    db.prepare(`
      UPDATE categorization_rules
      SET keyword = ?, match_type = ?, category_id = ?, person_id = ?, auto_type = ?,
          account_id = ?, priority = ?, is_active = ?
      WHERE id = ?
    `).run(keyword, match_type, category_id, person_id, auto_type, account_id, priority, is_active, id);

    if (Array.isArray(tag_ids)) {
      tagRepo.setTagsForRule(id, tag_ids);
    }
  })();

  return findById(id);
}

export function remove(id) {
  const db = getDatabase();
  return db.prepare('DELETE FROM categorization_rules WHERE id = ?').run(id);
}