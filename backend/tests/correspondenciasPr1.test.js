// PR1 motor de correspondências: migração v3, aliases e normalizador.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { canonicalDescription, confidenceToPercent, isGenericAliasPattern } from '../src/utils/merchant.js';
import { addAlias, backfillAliasesFromMatchKeywords, resolveAlias } from '../src/services/entityAliasService.js';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// BD v2 sintética com volume realista, pares ligados, órfão e keywords.
function v2Db(dir, total = 5401) {
  const dbPath = path.join(dir, 'test.sqlite');
  const db = new Database(dbPath);
  db.exec(fs.readFileSync(path.join(backendDir, 'src/db/schema.sql'), 'utf-8'));
  db.pragma('user_version = 2');
  db.exec(`INSERT INTO accounts (id, name, type) VALUES (1, 'Conta A', 'BANK'), (2, 'Conta B', 'REVOLUT');
    INSERT INTO categories (id, name, type) VALUES (1, 'Supermercado', 'EXPENSE');
    INSERT INTO people (id, name, type, match_keywords) VALUES
      (1, 'Pingo Doce', 'ENTITY', 'PINGO DOCE, COMPRA'),
      (2, 'Loja X', 'ENTITY', 'PINGO DOCE'),
      (3, 'Empregador', 'ENTITY', 'EMPRESA LDA');`);
  const insert = db.prepare(`INSERT INTO transactions
    (account_id, category_id, date, amount, description, type, confidence)
    VALUES (?, ?, '2026-01-05', ?, ?, ?, ?)`);
  const bulk = db.transaction(() => {
    for (let i = 0; i < total; i += 1) {
      insert.run(1, i % 3 ? 1 : null, -100 - (i % 500), `COMPRA LOJA ${i % 50}`, 'EXPENSE', i % 7 ? 0 : 0.95);
    }
  });
  bulk();
  // Par interno simétrico + órfão + assimétrico.
  const a = insert.run(1, null, -50000, 'TRF REVOLUT', 'TRANSFER', 0).lastInsertRowid;
  const b = insert.run(2, null, 50000, 'TRF CONTA A', 'TRANSFER', 0).lastInsertRowid;
  const orphan = insert.run(1, null, -1000, 'TRF PERDIDA', 'EXPENSE', 0).lastInsertRowid;
  const asym = insert.run(1, null, -2000, 'TRF UNICA', 'EXPENSE', 0).lastInsertRowid;
  const asymTarget = insert.run(2, null, 2000, 'TRF RECEBIDA', 'INCOME', 0).lastInsertRowid;
  db.prepare('UPDATE transactions SET linked_transaction_id = ? WHERE id = ?').run(b, a);
  db.prepare('UPDATE transactions SET linked_transaction_id = ? WHERE id = ?').run(a, b);
  db.pragma('foreign_keys = OFF');
  db.prepare('UPDATE transactions SET linked_transaction_id = 999999 WHERE id = ?').run(orphan);
  db.prepare('UPDATE transactions SET linked_transaction_id = ? WHERE id = ?').run(asymTarget, asym);
  const invariants = db.prepare(
    'SELECT account_id, COUNT(*) n, SUM(amount) s FROM transactions GROUP BY account_id ORDER BY account_id').all();
  db.close();
  return { dbPath, invariants, orphan: Number(orphan) };
}

function initInSubprocess(dbPath) {
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { initDatabase } from './src/db/database.js';
    const db = initDatabase();
    const rows = db.prepare('SELECT account_id, COUNT(*) n, SUM(amount) s FROM transactions GROUP BY account_id ORDER BY account_id').all();
    const report = db.prepare("SELECT details FROM audit_log WHERE action = 'migration_v3_backfill' ORDER BY id DESC").get();
    console.log(JSON.stringify({
      version: db.pragma('user_version', { simple: true }),
      integrity: db.pragma('integrity_check')[0].integrity_check,
      rows,
      links: db.prepare('SELECT link_type, allocated_cents, confidence, status FROM transaction_links ORDER BY id').all(),
      aliases: db.prepare('SELECT person_id, normalized_pattern FROM entity_aliases ORDER BY normalized_pattern').all(),
      confidence: db.prepare('SELECT MIN(confidence) lo, MAX(confidence) hi, SUM(confidence = 95) n95 FROM transactions').get(),
      report: report ? JSON.parse(report.details) : null
    }));`],
  { cwd: backendDir, env: { ...process.env, DB_PATH: dbPath }, encoding: 'utf-8' });
  return JSON.parse(out.trim().split('\n').at(-1));
}

test('migração v3: 5400+, invariantes, snapshot .pre-v3.bak, backfill e relatório', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-v3-'));
  const { dbPath, invariants, orphan } = v2Db(dir);
  const result = initInSubprocess(dbPath);
  assert.equal(result.version, 3);
  assert.equal(result.integrity, 'ok');
  assert.deepEqual(result.rows, invariants);
  assert.ok(fs.existsSync(`${dbPath}.pre-v3.bak`), 'snapshot .pre-v3.bak existe');
  // Par simétrico deduplicado (1) + assimétrico (1); órfão reportado, sem link.
  assert.equal(result.links.length, 2);
  assert.ok(result.links.every((l) => l.link_type === 'INTERNAL_TRANSFER' && l.confidence === 100));
  assert.deepEqual(result.report.orphan_linked_ids, [orphan]);
  assert.equal(result.report.asymmetric_linked_ids.length, 1);
  // PINGO DOCE ambíguo (2 donos) rejeitado; COMPRA genérico rejeitado.
  assert.deepEqual(result.aliases, [{ person_id: 3, normalized_pattern: 'EMPRESA LDA' }]);
  assert.deepEqual(result.report.ambiguous_aliases, ['PINGO DOCE']);
  assert.equal(result.report.generic_aliases_rejected, 1);
  // Legado float 0.95 normalizado para 95; escala sempre 0-100.
  assert.equal(result.confidence.lo, 0);
  assert.equal(result.confidence.hi, 95);
  assert.ok(result.confidence.n95 > 700);
  const again = initInSubprocess(dbPath);
  assert.equal(again.version, 3);
  assert.equal(again.links.length, 2, 'idempotente: sem links duplicados');
});

test('migração v3: falha faz rollback total', async () => {
  const { runMigrations, MIGRATIONS } = await import('../src/db/migrations.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-v3rb-'));
  const { dbPath, invariants } = v2Db(dir, 10);
  const db = new Database(dbPath);
  const broken = [...MIGRATIONS.filter((m) => m.version === 3),
    { version: 4, up: () => { throw new Error('boom'); } }];
  assert.throws(() => runMigrations(db, broken));
  assert.equal(db.pragma('user_version', { simple: true }), 2);
  assert.equal(db.prepare(
    "SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='transaction_links'").get().n, 1,
  'schema.sql já cria a tabela; rollback é da migração, dados intactos');
  assert.deepEqual(db.prepare(
    'SELECT account_id, COUNT(*) n, SUM(amount) s FROM transactions GROUP BY account_id ORDER BY account_id').all(),
  invariants);
  db.close();
});

test('invariante allocated: soma por origem nunca excede ABS(amount)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-v3cap-'));
  const { dbPath } = v2Db(dir, 10);
  initInSubprocess(dbPath);
  const db = new Database(dbPath);
  const [src, dst] = db.prepare('SELECT id FROM transactions ORDER BY id LIMIT 2').all().map((r) => r.id);
  const amount = Math.abs(db.prepare('SELECT amount FROM transactions WHERE id = ?').get(src).amount);
  const insert = db.prepare(`INSERT INTO transaction_links
    (link_type, source_tx_id, target_tx_id, allocated_cents) VALUES ('REIMBURSEMENT', ?, ?, ?)`);
  insert.run(src, dst, amount);
  assert.throws(() => insert.run(src, dst, 1), /allocated_cents|UNIQUE/);
  const dst2 = db.prepare('SELECT id FROM transactions ORDER BY id LIMIT 1 OFFSET 2').get().id;
  assert.throws(() => insert.run(src, dst2, 1), /allocated_cents excede/);
  // confidence fora de 0-100 é normalizado na fronteira.
  db.prepare('UPDATE transactions SET confidence = 0.5 WHERE id = ?').run(src);
  assert.equal(db.prepare('SELECT confidence FROM transactions WHERE id = ?').get(src).confidence, 50);
  db.prepare('UPDATE transactions SET confidence = 250 WHERE id = ?').run(src);
  assert.equal(db.prepare('SELECT confidence FROM transactions WHERE id = ?').get(src).confidence, 100);
  db.close();
});

test('aliases: ambíguo/genérico rejeitados, resolução única', () => {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT, match_keywords TEXT);
    CREATE TABLE entity_aliases (id INTEGER PRIMARY KEY AUTOINCREMENT,
      person_id INTEGER NOT NULL, normalized_pattern TEXT NOT NULL UNIQUE,
      match_type TEXT NOT NULL DEFAULT 'EXACT', hits_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
    INSERT INTO people VALUES (1, 'A', 'LOJA BOA, TRF'), (2, 'B', 'LOJA BOA');`);
  assert.throws(() => addAlias(db, 1, 'COMPRA'), /genérico/);
  addAlias(db, 1, 'Mercado Central');
  assert.throws(() => addAlias(db, 2, 'MERCADO CENTRAL'), /ambíguo/);
  assert.equal(resolveAlias(db, 'COMPRA MERCADO CENTRAL LISBOA').person_id, 1);
  assert.equal(resolveAlias(db, 'COMPRA DESCONHECIDA'), null);
  const report = backfillAliasesFromMatchKeywords(db);
  assert.deepEqual(report.ambiguous, ['LOJA BOA']);
  assert.equal(report.generic_rejected, 1);
  db.close();
});

test('normalizador: 20+ formatos bancários PT', () => {
  const cases = [
    ['COMPRA PINGO DOCE LISBOA', 'card', 'PINGO DOCE'],
    ['COMPRA BK17333 PORTO', 'card', null],
    ['TRF MBWAY JOAO SILVA', 'mbway', null],
    ['MB WAY ANA COSTA', 'mbway', null],
    ['TRANSFERENCIA SEPA EMPRESA LDA', 'transfer', null],
    ['TRF IMEDIATA MARIA', 'transfer', null],
    ['LEVANTAMENTO ATM LISBOA', 'atm', 'LEVANTAMENTO'],
    ['MULTIBANCO GAIA', 'atm', 'LEVANTAMENTO'],
    ['DD EDP COMERCIAL', 'direct_debit', null],
    ['DEBITO DIRETO NOS', 'direct_debit', null],
    ['PAGAMENTO SERVICOS MEO', 'other', null],
    ['COMISSAO MANUTENCAO CONTA', 'fee', null],
    ['IMPOSTO SELO', 'fee', null],
    ['JUROS DEPOSITO', 'fee', null],
    ['COMPRA REVOLUT', 'topup', 'REVOLUT'],
    ['TRF MOEY', 'topup', null],
    ['COMPRA CURVE LONDRES', 'topup', null],
    ['CARREGAMENTO WISE', 'topup', null],
    ['COMPRA CONTINENTE MODELO BRAGA', 'card', null],
    ['ANULACAO COMPRA AMAZON', 'other', null],
    ['REEMBOLSO LOJA X', 'other', null],
    ['DEPOSITO NUMERARIO', 'other', null],
    ['PAG IMPOSTO CIRCULACAO', 'other', null],
    ['COMPRA GALP ENERGIA', 'card', null]
  ];
  assert.ok(cases.length >= 20);
  for (const [desc, method, key] of cases) {
    const canonical = canonicalDescription(desc);
    assert.equal(canonical.payment_method, method, desc);
    if (key) assert.equal(canonical.normalized_key, key, desc);
  }
  assert.equal(canonicalDescription('TRF PT50 0002 0123 1234 5678 9015 4').iban,
    'PT50000201231234567890154');
  assert.equal(confidenceToPercent(0.95), 95);
  assert.equal(confidenceToPercent(95), 95);
  assert.equal(confidenceToPercent(1.5), 2);
  assert.equal(confidenceToPercent(-1), 0);
  assert.ok(isGenericAliasPattern('TRF'));
  assert.ok(isGenericAliasPattern('COMPRA PAGAMENTO'));
  assert.ok(!isGenericAliasPattern('PINGO DOCE'));
});
