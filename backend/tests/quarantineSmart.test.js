// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('quarentena: confiança, filtros por ano, lote e desfazer', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-quarantine-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { initDatabase } from './src/db/database.js';
    import { listQuarantine, bulkResolveQuarantine, undoQuarantineBulk } from './src/services/importService.js';
    const db = initDatabase();
    const account = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('Conta Sintética', 'BANK')").run().lastInsertRowid);
    const matched = Number(db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, '2018-03-02', -1200, 'LOJA EXEMPLO', 'EXPENSE')").run(account).lastInsertRowid);
    const insert = db.prepare("INSERT INTO import_quarantine (account_id, date, amount, description, suggested_type, matched_transaction_id, reason, external_hash) VALUES (?, ?, -1200, 'LOJA EXEMPLO', 'EXPENSE', ?, ?, ?)");
    const exact = Number(insert.run(account, '2018-03-02', matched, 'EXACT_HASH', 'hash-exact').lastInsertRowid);
    const similar = Number(insert.run(account, '2019-03-02', matched, 'SIMILAR_MOVEMENT', 'hash-similar').lastInsertRowid);
    const all = listQuarantine();
    const oldOnly = listQuarantine({ year: 2018, minConfidence: 95, recommendation: 'IGNORE' });
    const batch = bulkResolveQuarantine([exact, similar], 'IMPORT');
    const afterImport = db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n;
    const pendingAfterImport = listQuarantine().length;
    undoQuarantineBulk(batch.batch_id);
    console.log(JSON.stringify({ all, oldOnly, batch, afterImport, pendingAfterImport,
      afterUndo: db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n,
      pendingAfterUndo: listQuarantine().length }));
  `], { cwd: backendDir, env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') }, encoding: 'utf-8' });
  const result = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(result.all.length, 2);
  assert.equal(result.oldOnly.length, 1);
  assert.equal(result.oldOnly[0].duplicate_confidence, 100);
  assert.ok(result.all.every((item) => item.group_key && item.year));
  assert.equal(result.afterImport, 3);
  assert.equal(result.pendingAfterImport, 0);
  assert.equal(result.afterUndo, 1);
  assert.equal(result.pendingAfterUndo, 2);
});
