// Unificar contas multi-fonte: preview saldos/movimentos, merge, undo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-merge-acc-'));
process.env.DB_PATH = path.join(tmp, 't.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const cleanup = await import('../src/services/cleanupService.js');

test('preview multi, merge transacional e undo único', () => {
  const db = initDatabase();
  const mk = (name) => Number(db.prepare(
    "INSERT INTO accounts (name, type, parser_type, initial_balance) VALUES (?, 'BANK', 'SANTANDER', 1000)").run(name).lastInsertRowid);
  const main = mk('Santander Principal'); const a = mk('Santander ...9020'); const b = mk('Santander 9020');
  const ins = db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, '2026-01-01', -500, 'COMPRA X', 'EXPENSE')");
  ins.run(main); ins.run(a); ins.run(a); ins.run(b);
  const preview = cleanup.mergeAccounts({ target_id: main, source_ids: [a, b], preview: true });
  assert.equal(preview.totals.movements, 3);
  assert.equal(preview.sources.length, 2);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM accounts').get().n >= 3, true);
  const merged = cleanup.mergeAccounts({ target_id: main, source_ids: [a, b] });
  assert.equal(merged.moved_transactions, 3);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM transactions WHERE account_id = ?').get(main).n, 4);
  cleanup.undoCleanupAction(merged.batch_id);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM transactions WHERE account_id = ?').get(a).n, 2);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM transactions WHERE account_id = ?').get(b).n, 1);
});
