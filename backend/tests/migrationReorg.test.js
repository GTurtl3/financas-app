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

// BD legada mínima (pré-migração): schema antigo sem colunas novas.
function legacyDb(dir) {
  const dbPath = path.join(dir, 'test.sqlite');
  const db = new Database(dbPath);
  db.exec(`
    CREATE TABLE accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL CHECK (type IN ('BANK','REVOLUT','CASH','CARD','OTHER')),
      parser_type TEXT NOT NULL DEFAULT 'MANUAL' CHECK (parser_type IN ('SANTANDER','REVOLUT','MANUAL','GENERIC')),
      initial_balance INTEGER NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'EUR',
      is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL CHECK (type IN ('EXPENSE','INCOME','BOTH')),
      color TEXT NOT NULL DEFAULT '#64748B', icon TEXT NOT NULL DEFAULT 'tag',
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE transactions (id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL, category_id INTEGER, person_id INTEGER,
      date TEXT NOT NULL, amount INTEGER NOT NULL, description TEXT NOT NULL, notes TEXT,
      type TEXT NOT NULL, linked_transaction_id INTEGER, external_hash TEXT,
      source TEXT NOT NULL DEFAULT 'MANUAL', created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT NOT NULL,
      entity TEXT, entity_id INTEGER, details TEXT, undone_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
    INSERT INTO accounts (id, name, type) VALUES (1, 'Conta A', 'BANK'), (2, 'Conta B', 'BANK');
    INSERT INTO categories (id, name, type) VALUES (1, 'Supermercado', 'EXPENSE');
    INSERT INTO transactions (account_id, category_id, date, amount, description, type) VALUES
      (1, 1, '2026-01-05', -1234, 'COMPRA PINGO DOCE LISBOA', 'EXPENSE'),
      (1, NULL, '2026-01-06', 19144588, 'TRF SALARIO EMPRESA', 'INCOME'),
      (1, NULL, '2026-01-07', -5000, 'TRF MBWAY AMIGO', 'EXPENSE'),
      (2, NULL, '2026-01-08', -2000, 'LEVANTAMENTO ATM', 'EXPENSE');
  `);
  db.close();
  return dbPath;
}

function initInSubprocess(dbPath) {
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { initDatabase } from './src/db/database.js';
    const db = initDatabase();
    const rows = db.prepare('SELECT account_id, COUNT(*) n, SUM(amount) s FROM transactions GROUP BY account_id ORDER BY account_id').all();
    const txs = db.prepare('SELECT description, payment_method, normalized_key, classification_source, is_locked, review_status FROM transactions ORDER BY id').all();
    console.log(JSON.stringify({ version: db.pragma('user_version', { simple: true }), rows, txs,
      auditCols: db.prepare('PRAGMA table_info(audit_log)').all().map((c) => c.name) }));
  `], { cwd: backendDir, env: { ...process.env, DB_PATH: dbPath }, encoding: 'utf-8' });
  return JSON.parse(out.trim().split('\n').at(-1));
}

// Main Logic
test('migrações v1+v2: invariantes COUNT/SUM por conta, backfill, backup, idempotente', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-mig-'));
  const dbPath = legacyDb(dir);
  const result = initInSubprocess(dbPath);
  assert.equal(result.version, 2);
  assert.deepEqual(result.rows, [
    { account_id: 1, n: 3, s: 19138354 },
    { account_id: 2, n: 1, s: -2000 }
  ]);
  assert.equal(result.txs[0].payment_method, 'card');
  assert.equal(result.txs[0].classification_source, 'migration_review');
  assert.equal(result.txs[0].review_status, 'ok');
  assert.equal(result.txs[1].payment_method, 'transfer');
  assert.equal(result.txs[1].review_status, 'unpaired_transfer');
  assert.equal(result.txs[2].payment_method, 'mbway');
  assert.equal(result.txs[3].payment_method, 'atm');
  assert.ok(result.txs.every((t) => t.is_locked === 0 && t.normalized_key));
  assert.ok(result.auditCols.includes('after_json'));
  const backup = `${dbPath}.pre-migration-v2.bak`;
  assert.ok(fs.existsSync(backup), 'backup pré-migração existe');
  const mtime = fs.statSync(backup).mtimeMs;
  const again = initInSubprocess(dbPath);
  assert.equal(again.version, 2);
  assert.equal(fs.statSync(backup).mtimeMs, mtime, 'segundo arranque não remigra nem reescreve backup');
});

test('migração: falha a meio faz rollback total (versão e dados intactos)', async () => {
  const { runMigrations } = await import('../src/db/migrations.js');
  const db = new Database(':memory:');
  db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT); INSERT INTO t VALUES (1, 'a')");
  assert.throws(() => runMigrations(db, [{
    version: 1,
    up: (d) => { d.exec('ALTER TABLE t ADD COLUMN x TEXT'); throw new Error('boom'); }
  }]));
  assert.equal(db.pragma('user_version', { simple: true }), 0);
  assert.deepEqual(db.prepare('PRAGMA table_info(t)').all().map((c) => c.name), ['id', 'v']);
  assert.equal(db.prepare('SELECT v FROM t WHERE id = 1').get().v, 'a');
  db.close();
});
