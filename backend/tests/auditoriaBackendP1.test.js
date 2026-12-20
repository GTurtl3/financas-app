// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeStatement } from '../src/utils/universalImport.js';

// BD temporária própria para todo o ficheiro
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-p1-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { initDatabase, closeDatabase } = await import('../src/db/database.js');
const importService = await import('../src/services/importService.js');
const accountRepo = await import('../src/repositories/accountRepository.js');
const debtService = await import('../src/services/debtService.js');
const { getSummary } = await import('../src/services/netWorthService.js');
const { currentTotalBalance } = await import('../src/repositories/planningRepository.js');
const { createApp } = await import('../src/app.js');
const { ensureInstanceSecret, createBootstrapCode } = await import('../src/auth/localAuth.js');

test('extrato descendente: saldo de fecho é o último do mesmo dia', () => {
  const db = initDatabase();
  const cashId = db.prepare("SELECT id FROM accounts WHERE name = 'Dinheiro'").get().id;
  // Cronológico: 100,00 -> 90,00 -> 95,00 (fecho). Ficheiro descendente = inverso.
  const descending = [
    { date: '2026-01-02', description: 'ENTRADA', amount: 500, balance: 9500 },
    { date: '2026-01-02', description: 'COMPRA', amount: -1000, balance: 9000 },
    { date: '2026-01-01', description: 'SALARIO', amount: 10000, balance: 10000 }
  ];
  const check = importService.checkStatementBalance(descending, cashId);
  assert.equal(check.statement_balance, 9500);
  assert.equal(check.statement_balance_date, '2026-01-02');
  assert.equal(check.internal_mismatches, 0);

  const preview = importService.summarizePreview({ movements: descending });
  assert.equal(preview.summary.opening_balance, 0);
  assert.equal(preview.summary.closing_balance, 9500);
  assert.equal(preview.summary.date_start, '2026-01-01');
  assert.equal(preview.summary.date_end, '2026-01-02');

  // Ascendente continua igual; mesmo dia sem saldos usa a direção das datas.
  const ascending = [...descending].reverse();
  assert.equal(importService.checkStatementBalance(ascending, cashId).statement_balance, 9500);
  const ordered = importService.orderMovementsChronologically(
    descending.map(({ balance, ...m }) => m)
  );
  assert.deepEqual(ordered.map((m) => m.description), ['SALARIO', 'COMPRA', 'ENTRADA']);
});

test('current_balance = saldo do extrato + movimentos posteriores à data dele', () => {
  const db = initDatabase();
  const insertAccount = db.prepare(
    'INSERT INTO accounts (name, type, initial_balance) VALUES (?, ?, ?)'
  );
  const insertTx = db.prepare(
    'INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, ?, ?, ?, ?)'
  );

  const a = Number(insertAccount.run('Banco A', 'BANK', 1000).lastInsertRowid);
  insertTx.run(a, '2026-01-05', 9000, 'ENTRADA', 'INCOME'); // computado 10000
  accountRepo.recordStatementBalance(a, 9500, '2026-01-10');
  insertTx.run(a, '2026-01-11', -500, 'COMPRA DEPOIS', 'EXPENSE');

  const b = Number(insertAccount.run('Banco B', 'BANK', 0).lastInsertRowid);
  insertTx.run(b, '2026-01-05', 5000, 'ENTRADA', 'INCOME');
  accountRepo.recordStatementBalance(b, 5000, '2026-01-10');
  insertTx.run(b, '2026-01-12', 1000, 'ENTRADA DEPOIS', 'INCOME');

  const accountA = accountRepo.findByIdWithBalance(a);
  assert.equal(accountA.current_balance, 9000); // 9500 - 500, sem duplicar o passado
  assert.equal(accountA.balance_difference, 500); // só até à data do extrato
  assert.equal(accountA.is_reconciled, 0);

  const accountB = accountRepo.findAllWithBalance().find((x) => x.id === b);
  assert.equal(accountB.current_balance, 6000);
  assert.equal(accountB.balance_difference, 0);
  assert.equal(accountB.is_reconciled, 1);

  // Totais (património/previsão) usam a mesma fórmula; Dinheiro = 0.
  assert.equal(getSummary().accounts_cents, 15000);
  assert.equal(currentTotalBalance(), 15000);
});

test('batch multi-conta: cada ficheiro resolve a sua conta detetada', async () => {
  const santander = Buffer.from(
    'Data Operação;Descrição;Montante;Saldo\n02/01/2026;COMPRA A;-10,00;90,00\n', 'utf-8'
  );
  const revolut = Buffer.from(
    'Completed Date,Description,Amount,Balance\n2026-01-02,COMPRA B,-20.00,80.00\n', 'utf-8'
  );
  const result = await importService.importBatchAsync({
    files: [
      { fileBuffer: santander, originalName: 'santander-janeiro.csv' },
      { fileBuffer: revolut, originalName: 'revolut-janeiro.csv' }
    ],
    createDetectedAccount: true
  });
  assert.equal(result.ok_files, 2, JSON.stringify(result.files));
  assert.notEqual(result.files[0].account_id, result.files[1].account_id);
  assert.equal(result.account_id, null); // lote com 2 contas não finge uma só
  assert.equal(result.account_ids.length, 2);

  const db = initDatabase();
  for (const file of result.files) {
    assert.equal(
      db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE account_id = ?')
        .get(file.account_id).n,
      1
    );
  }
  const names = db.prepare('SELECT name FROM accounts ORDER BY id').all().map((r) => r.name);
  assert.ok(names.includes('Santander') && names.includes('Revolut'));
});

test('MT940: RC sai e RD entra (estornos invertem o sinal)', () => {
  const mt940 = [':20:EXEMPLO', ':25:PT50000000000000000000000', ':28C:1/1',
    ':60F:C260101EUR1000,00',
    ':61:2601020102C100,00NTRFNONREF', ':86:CREDITO',
    ':61:2601020102D30,00NTRFNONREF', ':86:DEBITO',
    ':61:2601030103RC100,00NTRFNONREF', ':86:ESTORNO CREDITO',
    ':61:2601030103RD30,00NTRFNONREF', ':86:ESTORNO DEBITO',
    ':62F:C260103EUR1000,00'].join('\n');
  const parsed = analyzeStatement(Buffer.from(mt940), 'extrato.mt940');
  assert.deepEqual(parsed.movements.map((m) => m.amount), [10000, -3000, -10000, 3000]);
  assert.equal(parsed.statementBalance, 100000);
});

test('settlement acima do que falta da dívida é rejeitado', () => {
  const db = initDatabase();
  const personId = Number(db.prepare("INSERT INTO people (name) VALUES ('Pessoa P1')")
    .run().lastInsertRowid);
  const debt = debtService.createAvulsaDebt({
    person_id: personId, direction: 'OWED_TO_ME', amount: 10000,
    description: 'Divida P1', date: '2026-01-01'
  });
  const settle = (amount) => debtService.createSettlement({
    person_id: personId, debt_id: debt.id, payment_method: 'CASH',
    direction: 'PAID_ME', amount, date: '2026-01-02'
  });
  settle(6000);
  assert.throws(() => settle(4001), /excede o montante em falta/);
  settle(4000); // exatamente o resto: ok
  assert.throws(() => settle(1), /excede o montante em falta/);
  assert.equal(
    db.prepare('SELECT COUNT(*) AS n FROM debt_settlements WHERE debt_id = ?').get(debt.id).n,
    2
  );
  assert.equal(db.prepare('SELECT status FROM debts WHERE id = ?').get(debt.id).status, 'SETTLED');
});

test('rota uncategorized-groups não cai em /:id e cookie malformado dá 400', async (t) => {
  const authDbPath = path.join(tmpDir, 'auth.sqlite');
  const secret = ensureInstanceSecret(authDbPath);
  const app = createApp({ auth: { databasePath: authDbPath, secret } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  const boot = await fetch(`${base}/auth/bootstrap?code=${encodeURIComponent(createBootstrapCode(secret))}`,
    { redirect: 'manual' });
  const cookie = (boot.headers.get('set-cookie') || '').split(';')[0];
  const groups = await fetch(`${base}/api/transactions/uncategorized-groups`, { headers: { cookie } });
  assert.equal(groups.status, 200);
  const body = await groups.json();
  assert.ok(Array.isArray(body.groups));
  assert.equal(typeof body.totalUncategorized, 'number');

  for (const route of ['/api/modules', '/api/auth/status']) {
    const malformed = await fetch(`${base}${route}`, {
      headers: { cookie: 'financas_session=%' }
    });
    assert.equal(malformed.status, 400, route);
  }
});

test('seed não ressuscita depois de apagar contas, categorias e tags', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-seed-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { initDatabase, closeDatabase } from './src/db/database.js';
    const counts = (db) => ({
      accounts: db.prepare('SELECT COUNT(*) AS n FROM accounts').get().n,
      categories: db.prepare('SELECT COUNT(*) AS n FROM categories').get().n,
      tags: db.prepare('SELECT COUNT(*) AS n FROM tags').get().n
    });
    let db = initDatabase();
    const first = counts(db);
    db.exec('DELETE FROM accounts; DELETE FROM categories; DELETE FROM tags;');
    closeDatabase();
    db = initDatabase();
    const afterRestart = counts(db);
    closeDatabase();
    console.log(JSON.stringify({ first, afterRestart }));
  `], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') },
    encoding: 'utf-8'
  });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  assert.ok(r.first.accounts >= 1 && r.first.categories > 0 && r.first.tags > 0);
  assert.deepEqual(r.afterRestart, { accounts: 0, categories: 0, tags: 0 });
  fs.rmSync(dir, { recursive: true, force: true });
});

test.after(() => {
  closeDatabase();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
