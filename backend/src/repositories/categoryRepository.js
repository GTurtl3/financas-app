// Imports
import { getDatabase } from '../db/database.js';

// Main Logic
export function findAll(typeFilter = null) {
  const db = getDatabase();
  if (typeFilter) {
    return db.prepare('SELECT * FROM categories WHERE type = ? ORDER BY name ASC').all(typeFilter);
  }
  return db.prepare('SELECT * FROM categories ORDER BY type ASC, name ASC').all();
}

export function findById(id) {
  const db = getDatabase();
  return db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
}

export function create({ name, type, color, icon }) {
  const db = getDatabase();
  const result = db.prepare(`
    INSERT INTO categories (name, type, color, icon)
    VALUES (?, ?, ?, ?)
  `).run(name, type, color, icon);

  return findById(result.lastInsertRowid);
}

// Get-or-create atómico: importar muitos ficheiros nunca rebenta com
// UNIQUE categories.name se a categoria já existir (cache desatualizada,
// nome com acentos, ou criação concorrente).
export function getOrCreate({ name, type, color, icon }) {
  const db = getDatabase();
  db.prepare(`
    INSERT OR IGNORE INTO categories (name, type, color, icon)
    VALUES (?, ?, ?, ?)
  `).run(name, type, color, icon);
  return db.prepare('SELECT * FROM categories WHERE name = ?').get(name);
}

export function update(id, { name, type, color, icon }) {
  const db = getDatabase();
  db.prepare(`
    UPDATE categories
    SET name = ?, type = ?, color = ?, icon = ?
    WHERE id = ?
  `).run(name, type, color, icon, id);

  return findById(id);
}

export function remove(id) {
  const db = getDatabase();
  return db.prepare('DELETE FROM categories WHERE id = ?').run(id);
}