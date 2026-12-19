// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// BD temporária própria (dados sintéticos); nunca toca na BD real.
function runScenario() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-sorting-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { initDatabase } from './src/db/database.js';
    import {
      listTransactions, getUncategorizedGroups, bulkUpdateTransactions
    } from './src/services/transactionService.js';
    const db = initDatabase();
    const acc = (name) => Number(db.prepare(
      "INSERT INTO accounts (name, type) VALUES (?, 'BANK')").run(name).lastInsertRowid);
    const cat = (name) => Number(db.prepare(
      "INSERT INTO categories (name, type) VALUES (?, 'BOTH')").run(name).lastInsertRowid);
    const zebra = acc('Zebra Bank');
    const alfa = acc('alfa Bank');
    const casa = cat('Casa');
    const alimentacao = cat('Alimentação');
    const insert = db.prepare(
      'INSERT INTO transactions (account_id, category_id, date, amount, description, type) VALUES (?, ?, ?, ?, ?, ?)');
    insert.run(zebra, null, '2026-01-03', -300, 'COMPRA LOJA EXEMPLO', 'EXPENSE');
    insert.run(alfa, alimentacao, '2026-01-01', -100, 'COMPRA LOJA EXEMPLO', 'EXPENSE');
    insert.run(alfa, null, '2026-01-05', 5000, 'SALARIO EXEMPLO', 'INCOME');
    insert.run(zebra, null, '2026-01-02', -200, 'COMPRA LOJA EXEMPLO', 'EXPENSE');
    insert.run(alfa, casa, '2026-01-04', -400, 'RENDA EXEMPLO', 'EXPENSE');

    const ids = (query) => listTransactions({ limit: 50, ...query }).items.map((tx) => tx.id);
    const names = (query, field) => listTransactions({ limit: 50, ...query }).items.map((tx) => tx[field]);
    let invalidSort = null;
    try { listTransactions({ sortBy: 'amount; DROP TABLE transactions' }); }
    catch (e) { invalidSort = e.status || e.statusCode; }
    let invalidDir = null;
    try { listTransactions({ sortBy: 'account', sortDir: 'sideways' }); }
    catch (e) { invalidDir = e.status || e.statusCode; }

    const sorted = {
      accountAsc: names({ sortBy: 'account', sortDir: 'asc' }, 'account_name'),
      accountDesc: names({ sortBy: 'account', sortDir: 'desc' }, 'account_name'),
      categoryAsc: names({ sortBy: 'category', sortDir: 'asc' }, 'category_name'),
      categoryDesc: names({ sortBy: 'category', sortDir: 'desc' }, 'category_name'),
      typeAsc: names({ sortBy: 'type', sortDir: 'asc' }, 'type'),
      typeDesc: names({ sortBy: 'type', sortDir: 'desc' }, 'type'),
      dateAsc: ids({ sortBy: 'date', sortDir: 'asc' }),
      amountDesc: ids({ sortBy: 'amount', sortDir: 'desc' }),
      descriptionAsc: names({ sortBy: 'description', sortDir: 'asc' }, 'description')
    };
    const groupsBefore = getUncategorizedGroups();
    const loja = groupsBefore.groups.find((g) => g.entityKey.includes('COMPRA'));
    const bulk = bulkUpdateTransactions({ ids: loja.transactionIds, category_id: casa });
    const groupsAfter = getUncategorizedGroups();

    console.log(JSON.stringify({
      ...sorted,
      invalidSort, invalidDir,
      stillThere: db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n,
      groupsBefore: {
        total: groupsBefore.totalUncategorized,
        loja: { count: loja.count, totalAmount: loja.totalAmount, firstDate: loja.firstDate, lastDate: loja.lastDate }
      },
      bulkUpdated: bulk.updatedCount,
      groupsAfterTotal: groupsAfter.totalUncategorized
    }));
  `], { cwd: backendDir, env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') }, encoding: 'utf-8' });
  return JSON.parse(out.trim().split('\n').at(-1));
}

test('ordenação server-side: conta/categoria/tipo asc/desc, sem categoria no fim', () => {
  const r = runScenario();
  // Conta (case-insensitive); dentro da conta, mais recentes primeiro
  assert.deepEqual(r.accountAsc, ['alfa Bank', 'alfa Bank', 'alfa Bank', 'Zebra Bank', 'Zebra Bank']);
  assert.deepEqual(r.accountDesc, ['Zebra Bank', 'Zebra Bank', 'alfa Bank', 'alfa Bank', 'alfa Bank']);
  // Categoria: nulos sempre no fim, nos dois sentidos
  assert.deepEqual(r.categoryAsc, ['Alimentação', 'Casa', null, null, null]);
  assert.deepEqual(r.categoryDesc, ['Casa', 'Alimentação', null, null, null]);
  assert.deepEqual(r.typeAsc, ['EXPENSE', 'EXPENSE', 'EXPENSE', 'EXPENSE', 'INCOME']);
  assert.deepEqual(r.typeDesc, ['INCOME', 'EXPENSE', 'EXPENSE', 'EXPENSE', 'EXPENSE']);
});

test('ordenação server-side: date/description/amount intactos e whitelist rejeita injeção', () => {
  const r = runScenario();
  assert.deepEqual(r.dateAsc, [2, 4, 1, 5, 3]);
  assert.deepEqual(r.amountDesc, [3, 2, 4, 1, 5]);
  assert.equal(r.descriptionAsc[0], 'COMPRA LOJA EXEMPLO');
  assert.equal(r.invalidSort, 400);
  assert.equal(r.invalidDir, 400);
  assert.equal(r.stillThere, 5);
});

test('grupos sem categoria: contagem/total/primeira e última data; categorizar em lote desce o total', () => {
  const r = runScenario();
  assert.equal(r.groupsBefore.total, 3);
  assert.deepEqual(r.groupsBefore.loja, {
    count: 2, totalAmount: -500, firstDate: '2026-01-02', lastDate: '2026-01-03'
  });
  assert.equal(r.bulkUpdated, 2);
  assert.equal(r.groupsAfterTotal, 1);
});
