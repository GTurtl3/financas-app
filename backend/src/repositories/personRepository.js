// Imports
import { getDatabase } from '../db/database.js';

// Main Logic
export function findAllWithBalances() {
  const db = getDatabase();
  return db.prepare(`
    SELECT
      p.*,
      COALESCE(d.owed_to_me_total, 0) AS owed_to_me_total,
      COALESCE(d.i_owe_total, 0) AS i_owe_total,
      COALESCE(s.paid_me_total, 0) AS paid_me_total,
      COALESCE(s.i_paid_total, 0) AS i_paid_total,
      (
        (COALESCE(d.owed_to_me_total, 0) - COALESCE(s.paid_me_total, 0)) -
        (COALESCE(d.i_owe_total, 0) - COALESCE(s.i_paid_total, 0))
      ) AS net_balance,
      COALESCE(tx.linked_count, 0) AS linked_count,
      COALESCE(tx.total_spent, 0) AS total_spent,
      COALESCE(tx.total_received, 0) AS total_received
    FROM people p
    LEFT JOIN (
      SELECT
        person_id,
        SUM(CASE WHEN direction = 'OWED_TO_ME' THEN amount ELSE 0 END) AS owed_to_me_total,
        SUM(CASE WHEN direction = 'I_OWE' THEN amount ELSE 0 END) AS i_owe_total
      FROM debts
      GROUP BY person_id
    ) d ON d.person_id = p.id
    LEFT JOIN (
      SELECT
        person_id,
        SUM(CASE WHEN direction = 'PAID_ME' THEN amount ELSE 0 END) AS paid_me_total,
        SUM(CASE WHEN direction = 'I_PAID' THEN amount ELSE 0 END) AS i_paid_total
      FROM debt_settlements
      GROUP BY person_id
    ) s ON s.person_id = p.id
    LEFT JOIN (
      SELECT
        person_id,
        COUNT(*) AS linked_count,
        COALESCE(SUM(CASE WHEN amount < 0 THEN ABS(amount) ELSE 0 END), 0) AS total_spent,
        COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) AS total_received
      FROM transactions
      WHERE person_id IS NOT NULL
      GROUP BY person_id
    ) tx ON tx.person_id = p.id
    ORDER BY ABS(net_balance) DESC, tx.linked_count DESC, p.name ASC
  `).all();
}

export function findByIdWithBalance(id) {
  const db = getDatabase();
  return db.prepare(`
    SELECT
      p.*,
      COALESCE(d.owed_to_me_total, 0) AS owed_to_me_total,
      COALESCE(d.i_owe_total, 0) AS i_owe_total,
      COALESCE(s.paid_me_total, 0) AS paid_me_total,
      COALESCE(s.i_paid_total, 0) AS i_paid_total,
      (
        (COALESCE(d.owed_to_me_total, 0) - COALESCE(s.paid_me_total, 0)) -
        (COALESCE(d.i_owe_total, 0) - COALESCE(s.i_paid_total, 0))
      ) AS net_balance,
      COALESCE(tx.linked_count, 0) AS linked_count,
      COALESCE(tx.total_spent, 0) AS total_spent,
      COALESCE(tx.total_received, 0) AS total_received
    FROM people p
    LEFT JOIN (
      SELECT
        person_id,
        SUM(CASE WHEN direction = 'OWED_TO_ME' THEN amount ELSE 0 END) AS owed_to_me_total,
        SUM(CASE WHEN direction = 'I_OWE' THEN amount ELSE 0 END) AS i_owe_total
      FROM debts
      GROUP BY person_id
    ) d ON d.person_id = p.id
    LEFT JOIN (
      SELECT
        person_id,
        SUM(CASE WHEN direction = 'PAID_ME' THEN amount ELSE 0 END) AS paid_me_total,
        SUM(CASE WHEN direction = 'I_PAID' THEN amount ELSE 0 END) AS i_paid_total
      FROM debt_settlements
      GROUP BY person_id
    ) s ON s.person_id = p.id
    LEFT JOIN (
      SELECT
        person_id,
        COUNT(*) AS linked_count,
        COALESCE(SUM(CASE WHEN amount < 0 THEN ABS(amount) ELSE 0 END), 0) AS total_spent,
        COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) AS total_received
      FROM transactions
      WHERE person_id IS NOT NULL
      GROUP BY person_id
    ) tx ON tx.person_id = p.id
    WHERE p.id = ?
  `).get(id);
}

export function findById(id) {
  const db = getDatabase();
  return db.prepare('SELECT * FROM people WHERE id = ?').get(id);
}

export function findAllForDedup() {
  const db = getDatabase();
  return db.prepare('SELECT id, name, match_keywords FROM people').all();
}

export function findTransactionsForDiscovery() {
  const db = getDatabase();
  return db.prepare('SELECT id, description, amount FROM transactions ORDER BY id DESC').all();
}

export function create({ name, type, match_keywords, notes }) {
  const db = getDatabase();
  const result = db.prepare(`
    INSERT INTO people (name, type, match_keywords, notes)
    VALUES (?, ?, ?, ?)
  `).run(name, type, match_keywords, notes);

  return findByIdWithBalance(result.lastInsertRowid);
}

export function update(id, { name, type, match_keywords, notes }) {
  const db = getDatabase();
  db.prepare(`
    UPDATE people
    SET name = ?, type = ?, match_keywords = ?, notes = ?
    WHERE id = ?
  `).run(name, type, match_keywords, notes, id);

  return findByIdWithBalance(id);
}

export function remove(id) {
  const db = getDatabase();
  return db.prepare('DELETE FROM people WHERE id = ?').run(id);
}