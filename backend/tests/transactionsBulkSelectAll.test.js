// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rootDir = path.resolve(backendDir, '..');

test('selecionar todos os filtrados acima de 500, confirmar contagem e desfazer', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-bulk-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { initDatabase } from './src/db/database.js';
    import { bulkUpdateTransactions } from './src/services/transactionService.js';
    import { undoAuditEntry } from './src/services/auditService.js';
    const db = initDatabase();
    const account = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('Conta Sintética', 'BANK')").run().lastInsertRowid);
    const category = Number(db.prepare("INSERT INTO categories (name, type) VALUES ('Categoria Sintética', 'EXPENSE')").run().lastInsertRowid);
    const insert = db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, '2020-01-01', -100, 'SINTETICO', 'EXPENSE')");
    db.transaction(() => { for (let i = 0; i < 650; i++) insert.run(account); })();
    let mismatch = null;
    try { bulkUpdateTransactions({ all_filtered: true, filters: { uncategorized: 'true' }, expected_count: 649, category_id: category }); }
    catch (e) { mismatch = e.status || e.statusCode; }
    const applied = bulkUpdateTransactions({ all_filtered: true, filters: { uncategorized: 'true' }, excluded_ids: [1], expected_count: 649, category_id: category });
    const categorized = db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE category_id = ?').get(category).n;
    const undone = undoAuditEntry(applied.batch_id);
    const afterUndo = db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE category_id IS NOT NULL').get().n;
    console.log(JSON.stringify({ mismatch, applied, categorized, undone, afterUndo }));
  `], { cwd: backendDir, env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') }, encoding: 'utf-8' });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(r.mismatch, 409);
  assert.equal(r.applied.updatedCount, 649);
  assert.equal(r.categorized, 649);
  assert.equal(r.undone.undone, 649);
  assert.equal(r.afterUndo, 0);
});

test('contraste global de inputs e botão selecionar todos', () => {
  const style = fs.readFileSync(path.join(rootDir, 'frontend/src/style.css'), 'utf-8');
  const view = fs.readFileSync(path.join(rootDir, 'frontend/src/views/TransactionsView.vue'), 'utf-8');
  const bulk = fs.readFileSync(path.join(rootDir, 'frontend/src/composables/useTransactionBulkActions.js'), 'utf-8');
  assert.match(style, /input:not\(\[type='checkbox'\]\)[\s\S]*background-color: rgb\(var\(--rgb-surface\)\)/);
  assert.match(style, /calendar-picker-indicator/);
  assert.match(view, /Selecionar todos os \{0\} filtrados/);
  assert.match(bulk, /all_filtered: true/);
});
