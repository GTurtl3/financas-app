// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('saldo usa extrato com diferença e bulk delete desfaz', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-balance-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { initDatabase } from './src/db/database.js';
    import { findAllWithBalance, recordStatementBalance } from './src/repositories/accountRepository.js';
    import { bulkDeleteTransactions } from './src/services/transactionService.js';
    import { undoAuditEntry } from './src/services/auditService.js';
    const db = initDatabase();
    const acc = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('Banco', 'BANK')").run().lastInsertRowid);
    const ins = db.prepare('INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, ?, ?, ?, ?)');
    const a = Number(ins.run(acc, '2026-01-01', 71896, 'ENTRADA', 'INCOME').lastInsertRowid);
    const b = Number(ins.run(acc, '2026-01-02', -100, 'COMPRA', 'EXPENSE').lastInsertRowid);
    recordStatementBalance(acc, 200, '2026-01-31');
    recordStatementBalance(acc, 99999, '2025-12-31');
    const account = findAllWithBalance().find((x) => x.id === acc);
    const del = bulkDeleteTransactions({ ids: [a, b] });
    const afterDelete = db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n;
    undoAuditEntry(del.batch_id);
    const afterUndo = db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n;
    console.log(JSON.stringify({ account, deleted: del.deletedCount, afterDelete, afterUndo }));
  `], { cwd: backendDir, env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') }, encoding: 'utf-8' });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(r.account.computed_balance, 71796);
  assert.equal(r.account.current_balance, 200);
  assert.equal(r.account.statement_balance, 200);
  assert.equal(r.account.balance_difference, 71596);
  assert.equal(r.deleted, 2);
  assert.equal(r.afterDelete, 0);
  assert.equal(r.afterUndo, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});
