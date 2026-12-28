// Unificar variantes (Ana Rita/Ana R./A. Rita): preview, merge
// transacional multi-fonte e undo único.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-merge-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const cleanup = await import('../src/services/cleanupService.js');

test('merge multi: preview não altera, funde tudo, undo repõe', () => {
  const db = initDatabase();
  const acc = Number(db.prepare(
    "INSERT INTO accounts (name, type, initial_balance) VALUES ('Conta', 'BANK', 0)").run().lastInsertRowid);
  const person = (name) => Number(db.prepare(
    "INSERT INTO people (name, type) VALUES (?, 'PERSON')").run(name).lastInsertRowid);
  const ana = person('Ana Rita'); const anaR = person('Ana R.'); const aRita = person('A. Rita');
  const tx = db.prepare(`INSERT INTO transactions
    (account_id, person_id, date, amount, description, type)
    VALUES (?, ?, '2026-01-01', -1000, 'TRF ANA', 'EXPENSE')`);
  tx.run(acc, ana); tx.run(acc, anaR); tx.run(acc, anaR); tx.run(acc, aRita);
  db.prepare("INSERT INTO entity_aliases (person_id, normalized_pattern) VALUES (?, 'ANA R')").run(anaR);
  const preview = cleanup.mergePeople({ target_id: ana, source_ids: [anaR, aRita], preview: true });
  assert.equal(preview.totals.movements, 3);
  assert.equal(preview.totals.aliases, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM people').get().n >= 3, true);
  const merged = cleanup.mergePeople({ target_id: ana, source_ids: [anaR, aRita] });
  assert.equal(merged.moved_transactions, 3);
  assert.equal(db.prepare(
    'SELECT COUNT(*) AS n FROM transactions WHERE person_id = ?').get(ana).n, 4);
  assert.equal(db.prepare(
    'SELECT COUNT(*) AS n FROM entity_aliases WHERE person_id = ?').get(ana).n, 1);
  cleanup.undoCleanupAction(merged.batch_id);
  assert.equal(db.prepare(
    'SELECT COUNT(*) AS n FROM transactions WHERE person_id = ?').get(anaR).n, 2);
  assert.ok(db.prepare('SELECT id FROM people WHERE id = ?').get(aRita));
});
