// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-pr3-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const transactionService = await import('../src/services/transactionService.js');
const ruleService = await import('../src/services/ruleService.js');
const auditService = await import('../src/services/auditService.js');
const accountService = await import('../src/services/accountService.js');
const importService = await import('../src/services/importService.js');

// Migração v2 em volume realista: 5400 movimentos, saldo de extrato
// antigo migra para checkpoint, invariantes COUNT/SUM intactos.
test('migração v2: 5400 movimentos, checkpoint migrado, updated_at, idempotente', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-pr3-mig-'));
  const dbPath = path.join(dir, 'test.sqlite');
  const legacy = new Database(dbPath);
  legacy.exec(`
    CREATE TABLE accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL, parser_type TEXT NOT NULL DEFAULT 'MANUAL',
      initial_balance INTEGER NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'EUR',
      is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')),
      statement_balance INTEGER, statement_balance_date TEXT,
      statement_balance_max_tx_id INTEGER);
    CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#64748B',
      icon TEXT NOT NULL DEFAULT 'tag', created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE transactions (id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL, category_id INTEGER, person_id INTEGER,
      date TEXT NOT NULL, amount INTEGER NOT NULL, description TEXT NOT NULL, notes TEXT,
      type TEXT NOT NULL, linked_transaction_id INTEGER, external_hash TEXT,
      source TEXT NOT NULL DEFAULT 'MANUAL', created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT NOT NULL,
      entity TEXT, entity_id INTEGER, details TEXT, undone_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
    INSERT INTO accounts (id, name, type, initial_balance, statement_balance,
      statement_balance_date, statement_balance_max_tx_id)
      VALUES (1, 'Conta A', 'BANK', 100000, 424242, '2026-01-31', 5400);
  `);
  const insert = legacy.prepare(`INSERT INTO transactions
    (account_id, date, amount, description, type) VALUES (1, '2026-01-15', ?, ?, 'EXPENSE')`);
  legacy.transaction(() => {
    for (let i = 0; i < 5400; i += 1) insert.run(-100 - (i % 7), `COMPRA LOJA ${i}`);
  })();
  const before = legacy.prepare(
    'SELECT COUNT(*) n, SUM(amount) s FROM transactions').get();
  legacy.close();

  const runInit = () => JSON.parse(execFileSync(process.execPath,
    ['--input-type=module', '-e', `
      import { initDatabase } from './src/db/database.js';
      const db = initDatabase();
      console.log(JSON.stringify({
        version: db.pragma('user_version', { simple: true }),
        tx: db.prepare('SELECT COUNT(*) n, SUM(amount) s, COUNT(updated_at) u FROM transactions').get(),
        checkpoints: db.prepare('SELECT account_id, balance_cents, checkpoint_date, max_tx_id, source FROM account_balance_checkpoints').all()
      }));`],
    { cwd: backendDir, env: { ...process.env, DB_PATH: dbPath }, encoding: 'utf-8' })
    .trim().split('\n').at(-1));

  const result = runInit();
  assert.equal(result.version, 3);
  assert.equal(result.tx.n, 5400);
  assert.equal(result.tx.s, before.s);
  assert.equal(result.tx.u, 5400, 'updated_at preenchido em todos');
  assert.deepEqual(result.checkpoints, [{
    account_id: 1, balance_cents: 424242, checkpoint_date: '2026-01-31',
    max_tx_id: 5400, source: 'migration'
  }]);
  assert.ok(fs.existsSync(`${dbPath}.pre-v3.bak`));
  const again = runInit();
  assert.equal(again.version, 3);
  assert.equal(again.checkpoints.length, 1, 'segundo arranque não duplica checkpoint');
});

test('is_locked: edição manual bloqueia; regras só sem categoria e desbloqueados', () => {
  const db = initDatabase();
  const accountId = Number(db.prepare(
    "INSERT INTO accounts (name, type) VALUES ('Banco PR3', 'BANK')").run().lastInsertRowid);
  const catManual = Number(db.prepare(
    "INSERT INTO categories (name, type) VALUES ('Manual PR3', 'EXPENSE')").run().lastInsertRowid);
  const catRule = Number(db.prepare(
    "INSERT INTO categories (name, type) VALUES ('Regra PR3', 'EXPENSE')").run().lastInsertRowid);

  // Manual com categoria nasce bloqueado, origem manual (minúsculas, como
  // os valores existentes unclassified/migration_review).
  const manual = transactionService.createTransaction({
    account_id: accountId, category_id: catManual, date: '2026-02-01',
    amount: -1000, description: 'MERCADO PR3 A', type: 'EXPENSE'
  });
  assert.equal(manual.is_locked, 1);
  assert.equal(manual.classification_source, 'manual');
  assert.ok(manual.updated_at);

  // Sem categoria e bloqueado por edição manual posterior (limpar categoria).
  const cleared = transactionService.createTransaction({
    account_id: accountId, date: '2026-02-02', amount: -2000,
    description: 'MERCADO PR3 B', type: 'EXPENSE'
  });
  transactionService.updateTransaction(cleared.id, { category_id: catManual });
  transactionService.updateTransaction(cleared.id, { category_id: null });
  const clearedRow = db.prepare(
    'SELECT category_id, is_locked, classification_source FROM transactions WHERE id = ?'
  ).get(cleared.id);
  assert.deepEqual(clearedRow,
    { category_id: null, is_locked: 1, classification_source: 'manual' });

  const free = transactionService.createTransaction({
    account_id: accountId, date: '2026-02-03', amount: -3000,
    description: 'MERCADO PR3 C', type: 'EXPENSE'
  });
  ruleService.createRule({ keyword: 'MERCADO PR3', category_id: catRule });
  const applied = ruleService.applyRulesToUncategorized();
  assert.equal(applied.updated, 1, 'só o desbloqueado sem categoria');
  const rows = db.prepare(
    'SELECT id, category_id, classification_source FROM transactions WHERE id IN (?, ?, ?) ORDER BY id'
  ).all(manual.id, cleared.id, free.id);
  assert.equal(rows[0].category_id, catManual);
  assert.equal(rows[1].category_id, null);
  assert.equal(rows[2].category_id, catRule);
  assert.equal(rows[2].classification_source, 'rule');
});

test('importação nunca cria categorias: existente usa, inexistente fica NULL', async () => {
  const db = initDatabase();
  const before = db.prepare('SELECT COUNT(*) n FROM categories').get().n;
  assert.equal(db.prepare(
    "SELECT COUNT(*) n FROM categories WHERE name = 'Taxas & Comissões'").get().n, 0);
  const csv = Buffer.from(
    'Data Operação;Descrição;Montante;Saldo\n'
    + '02/03/2026;COMISSAO MANUTENCAO CONTA;-10,00;90,00\n'
    + '03/03/2026;COMPRA CONTINENTE;-20,00;70,00\n', 'utf-8');
  const result = await importService.importBatchAsync({
    files: [{ fileBuffer: csv, originalName: 'santander-pr3.csv' }],
    createDetectedAccount: true
  });
  assert.equal(result.ok_files, 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM categories').get().n, before,
    'nenhuma categoria criada na importação');
  const fee = db.prepare(`SELECT c.name, t.classification_source
    FROM transactions t JOIN categories c ON c.id = t.category_id
    WHERE t.description LIKE '%COMISSAO%'`).get();
  // Seed novo já traz a categoria; resolver usa a existente, não cria.
  assert.equal(fee.name, 'Impostos e Taxas Bancárias');
  assert.equal(fee.classification_source, 'import_heuristic');
  const continente = db.prepare(`SELECT c.name, t.classification_source
    FROM transactions t JOIN categories c ON c.id = t.category_id
    WHERE t.description LIKE '%CONTINENTE%'`).get();
  assert.equal(continente.name, 'Alimentação e Supermercado');
  assert.equal(continente.classification_source, 'import_heuristic');
});

test('undo: edição posterior dá conflito 409; force explícito desfaz', () => {
  const db = initDatabase();
  const accountId = db.prepare("SELECT id FROM accounts WHERE name = 'Banco PR3'").get().id;
  const catA = db.prepare("SELECT id FROM categories WHERE name = 'Manual PR3'").get().id;
  const catB = db.prepare("SELECT id FROM categories WHERE name = 'Regra PR3'").get().id;
  const tx = transactionService.createTransaction({
    account_id: accountId, date: '2026-04-01', amount: -1500,
    description: 'LOJA UNDO PR3', type: 'EXPENSE'
  });
  const bulk = transactionService.bulkUpdateTransactions(
    { ids: [tx.id], category_id: catA });
  assert.ok(bulk.batch_id);
  // Edição manual posterior ao lote.
  transactionService.updateTransaction(tx.id, { category_id: catB });
  assert.throws(
    () => auditService.undoAuditEntry(bulk.batch_id),
    (error) => error.status === 409 && error.code === 'UNDO_CONFLICT');
  const still = db.prepare('SELECT category_id FROM transactions WHERE id = ?').get(tx.id);
  assert.equal(still.category_id, catB, 'conflito não apagou a edição');
  const undone = auditService.undoAuditEntry(bulk.batch_id, { force: true });
  assert.equal(undone.undone, 1);
  const after = db.prepare(
    'SELECT category_id, is_locked FROM transactions WHERE id = ?').get(tx.id);
  assert.deepEqual(after, { category_id: null, is_locked: 0 });
});

test('checkpoints: divergência de 1 cêntimo e intervalo entre checkpoints', () => {
  const db = initDatabase();
  const accountId = Number(db.prepare(`INSERT INTO accounts
    (name, type, initial_balance) VALUES ('Checkpoint PR3', 'BANK', 10000)`)
    .run().lastInsertRowid);
  db.prepare(`INSERT INTO transactions (account_id, date, amount, description, type)
    VALUES (?, '2026-05-10', -1000, 'COMPRA CHECKPOINT', 'EXPENSE')`).run(accountId);
  // Esperado 9000; extrato diz 9001 -> divergência de exatamente 1 cêntimo.
  const first = accountService.createAccountCheckpoint(accountId, {
    balance_cents: 9001, checkpoint_date: '2026-05-31'
  });
  assert.equal(first.expected_balance_cents, 9000);
  assert.equal(first.divergence_cents, 1);
  assert.equal(first.is_reconciled, 0);
  db.prepare(`INSERT INTO transactions (account_id, date, amount, description, type)
    VALUES (?, '2026-06-10', -501, 'COMPRA CHECKPOINT 2', 'EXPENSE')`).run(accountId);
  const second = accountService.createAccountCheckpoint(accountId, {
    balance_cents: 8500, checkpoint_date: '2026-06-30'
  });
  // Intervalo: 9001 - 501 = 8500 esperado, divergência 0.
  assert.equal(second.interval_from_checkpoint_id, first.id);
  assert.equal(second.expected_balance_cents, 8500);
  assert.equal(second.divergence_cents, 0);
  assert.equal(second.is_reconciled, 1);
  const listed = accountService.listAccountCheckpoints(accountId);
  assert.equal(listed.length, 2);
  const mirror = db.prepare(`SELECT statement_balance, statement_balance_date
    FROM accounts WHERE id = ?`).get(accountId);
  assert.deepEqual(mirror,
    { statement_balance: 8500, statement_balance_date: '2026-06-30' });
  assert.throws(() => accountService.listAccountCheckpoints(999999),
    (error) => error.status === 404);
  assert.throws(() => accountService.createAccountCheckpoint(accountId,
    { balance_cents: 1.5 }), (error) => error.status === 400);
});
