// Imports
import { getDatabase } from '../db/database.js';

// Main Logic
export function findAllWithUsageCount() {
  const db = getDatabase();
  return db.prepare(`
    SELECT
      t.*,
      COUNT(tt.transaction_id) AS usage_count
    FROM tags t
    LEFT JOIN transaction_tags tt ON tt.tag_id = t.id
    GROUP BY t.id
    ORDER BY LOWER(t.name) ASC
  `).all();
}

export function findById(id) {
  const db = getDatabase();
  return db.prepare('SELECT * FROM tags WHERE id = ?').get(id);
}

export function findByNameCaseInsensitive(name) {
  const db = getDatabase();
  return db.prepare('SELECT * FROM tags WHERE LOWER(name) = LOWER(?) LIMIT 1').get(name);
}

export function create({ name, color }) {
  const db = getDatabase();
  const result = db.prepare(`
    INSERT INTO tags (name, color)
    VALUES (?, ?)
  `).run(name, color);

  return findById(result.lastInsertRowid);
}

export function update(id, { name, color }) {
  const db = getDatabase();
  db.prepare(`
    UPDATE tags
    SET name = ?, color = ?
    WHERE id = ?
  `).run(name, color, id);

  return findById(id);
}

export function remove(id) {
  const db = getDatabase();
  return db.prepare('DELETE FROM tags WHERE id = ?').run(id);
}

export function findTagsForTransactions(transactionIds) {
  const map = new Map();
  if (!Array.isArray(transactionIds) || transactionIds.length === 0) {
    return map;
  }

  const db = getDatabase();
  const placeholders = transactionIds.map(() => '?').join(', ');
  const rows = db.prepare(`
    SELECT tt.transaction_id, t.id, t.name, t.color
    FROM transaction_tags tt
    JOIN tags t ON t.id = tt.tag_id
    WHERE tt.transaction_id IN (${placeholders})
    ORDER BY LOWER(t.name) ASC
  `).all(...transactionIds);

  for (const row of rows) {
    if (!map.has(row.transaction_id)) {
      map.set(row.transaction_id, []);
    }
    map.get(row.transaction_id).push({ id: row.id, name: row.name, color: row.color });
  }

  return map;
}

export function setTagsForTransaction(transactionId, tagIds) {
  const db = getDatabase();
  const deleteStmt = db.prepare('DELETE FROM transaction_tags WHERE transaction_id = ?');
  const insertStmt = db.prepare('INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)');

  db.transaction(() => {
    deleteStmt.run(transactionId);
    for (const tagId of tagIds) {
      insertStmt.run(transactionId, tagId);
    }
  })();
}

export function addTagsToTransaction(transactionId, tagIds) {
  if (!Array.isArray(tagIds) || tagIds.length === 0) return 0;
  const db = getDatabase();
  const insertStmt = db.prepare('INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)');

  let added = 0;
  for (const tagId of tagIds) {
    const res = insertStmt.run(transactionId, tagId);
    added += res.changes;
  }
  return added;
}

export function addTagsToTransactionsBulk(transactionIds, tagIds) {
  const db = getDatabase();
  const insertStmt = db.prepare('INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)');

  return db.transaction(() => {
    let added = 0;
    for (const txId of transactionIds) {
      for (const tagId of tagIds) {
        added += insertStmt.run(txId, tagId).changes;
      }
    }
    return added;
  })();
}

export function removeTagsFromTransactionsBulk(transactionIds, tagIds) {
  const db = getDatabase();
  const deleteStmt = db.prepare('DELETE FROM transaction_tags WHERE transaction_id = ? AND tag_id = ?');

  return db.transaction(() => {
    let removed = 0;
    for (const txId of transactionIds) {
      for (const tagId of tagIds) {
        removed += deleteStmt.run(txId, tagId).changes;
      }
    }
    return removed;
  })();
}

export function findTagsForRules(ruleIds) {
  const map = new Map();
  if (!Array.isArray(ruleIds) || ruleIds.length === 0) {
    return map;
  }

  const db = getDatabase();
  const placeholders = ruleIds.map(() => '?').join(', ');
  const rows = db.prepare(`
    SELECT rt.rule_id, t.id, t.name, t.color
    FROM categorization_rule_tags rt
    JOIN tags t ON t.id = rt.tag_id
    WHERE rt.rule_id IN (${placeholders})
    ORDER BY LOWER(t.name) ASC
  `).all(...ruleIds);

  for (const row of rows) {
    if (!map.has(row.rule_id)) {
      map.set(row.rule_id, []);
    }
    map.get(row.rule_id).push({ id: row.id, name: row.name, color: row.color });
  }

  return map;
}

export function setTagsForRule(ruleId, tagIds) {
  const db = getDatabase();
  const deleteStmt = db.prepare('DELETE FROM categorization_rule_tags WHERE rule_id = ?');
  const insertStmt = db.prepare('INSERT OR IGNORE INTO categorization_rule_tags (rule_id, tag_id) VALUES (?, ?)');

  db.transaction(() => {
    deleteStmt.run(ruleId);
    for (const tagId of tagIds) {
      insertStmt.run(ruleId, tagId);
    }
  })();
}