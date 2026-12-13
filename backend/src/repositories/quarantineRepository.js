// Imports
import { getDatabase } from '../db/database.js';

// Main Logic
export function findByHashInPendingOrIgnored(externalHash) {
  const db = getDatabase();
  return db.prepare(`
    SELECT * FROM import_quarantine
    WHERE external_hash = ? AND status IN ('PENDING', 'IGNORED')
    LIMIT 1
  `).get(externalHash);
}

export function findAllPending(accountId = null) {
  const db = getDatabase();
  const whereClause = accountId ? 'WHERE q.status = \'PENDING\' AND q.account_id = ?' : 'WHERE q.status = \'PENDING\'';
  const params = accountId ? [accountId] : [];

  return db.prepare(`
    SELECT
      q.*,
      a.name AS account_name,
      c.name AS suggested_category_name,
      c.color AS suggested_category_color,
      m.date AS matched_date,
      m.amount AS matched_amount,
      m.description AS matched_description,
      m.source AS matched_source
    FROM import_quarantine q
    JOIN accounts a ON a.id = q.account_id
    LEFT JOIN categories c ON c.id = q.suggested_category_id
    LEFT JOIN transactions m ON m.id = q.matched_transaction_id
    ${whereClause}
    ORDER BY q.date DESC, q.id DESC
  `).all(...params);
}

export function countPending() {
  const db = getDatabase();
  const row = db.prepare(`SELECT COUNT(*) AS total FROM import_quarantine WHERE status = 'PENDING'`).get();
  return row.total;
}

export function findById(id) {
  const db = getDatabase();
  return db.prepare('SELECT * FROM import_quarantine WHERE id = ?').get(id);
}

export function create(data) {
  const db = getDatabase();
  const result = db.prepare(`
    INSERT INTO import_quarantine (
      account_id, date, amount, description, suggested_category_id,
      suggested_type, matched_transaction_id, reason, external_hash, raw_data
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.account_id,
    data.date,
    data.amount,
    data.description,
    data.suggested_category_id ?? null,
    data.suggested_type,
    data.matched_transaction_id ?? null,
    data.reason,
    data.external_hash,
    JSON.stringify(data.raw_data ?? {})
  );

  return findById(result.lastInsertRowid);
}

export function markResolved(id, status) {
  const db = getDatabase();
  db.prepare(`
    UPDATE import_quarantine
    SET status = ?, resolved_at = datetime('now')
    WHERE id = ?
  `).run(status, id);

  return findById(id);
}