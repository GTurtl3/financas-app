// P2: contexto do saldo fecha ao cêntimo com o balanço de Movimentos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('summary expõe saldo inicial, transferências excluídas e saldo atual reconciliados', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-p2-balance-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { initDatabase } from './src/db/database.js';
    import { listTransactions } from './src/services/transactionService.js';
    const db = initDatabase();
    const acc = Number(db.prepare("INSERT INTO accounts (name, type, initial_balance) VALUES ('Banco', 'BANK', -50000)").run().lastInsertRowid);
    const other = Number(db.prepare("INSERT INTO accounts (name, type, initial_balance) VALUES ('Outra', 'BANK', 7000)").run().lastInsertRowid);
    const ins = db.prepare('INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, ?, ?, ?, ?)');
    ins.run(acc, '2026-01-01', 100000, 'ENTRADA', 'INCOME');
    ins.run(acc, '2026-01-02', -31643, 'DESPESA', 'EXPENSE');
    ins.run(acc, '2026-01-03', -10000, 'TRANSFERENCIA', 'TRANSFER');
    ins.run(other, '2026-01-04', 3000, 'OUTRA ENTRADA', 'INCOME');
    console.log(JSON.stringify({
      accountId: acc,
      selected: listTransactions({ accountId: acc, limit: 50 }),
      all: listTransactions({ limit: 50 })
    }));
  `], { cwd: backendDir, env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') }, encoding: 'utf-8' });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(r.selected.summary.net, 68357);
  assert.deepEqual(r.selected.summary.balance_context, {
    account_id: r.accountId,
    initial_balance: -50000,
    transfer_net: -10000,
    statement_adjustment: 0,
    current_balance: 8357
  });
  assert.equal(
    r.selected.summary.balance_context.initial_balance
      + r.selected.summary.net
      + r.selected.summary.balance_context.transfer_net
      + r.selected.summary.balance_context.statement_adjustment,
    r.selected.summary.balance_context.current_balance
  );
  assert.equal(r.all.summary.balance_context.account_id, null);
  assert.equal(r.all.summary.balance_context.current_balance, 18357);
  fs.rmSync(dir, { recursive: true, force: true });
});
