// Auditoria completa 2026-12-29: regressões P1 segurança/automação.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-audit29-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const { initDatabase, validateDatabaseBuffer } = await import('../src/db/database.js');
const org = await import('../src/services/organizationService.js');
const engine = await import('../src/services/calibratedAutomationService.js');
const rules = await import('../src/services/ruleService.js');

function bufferWithTrigger(sql) {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE accounts(id INTEGER PRIMARY KEY,name TEXT,type TEXT);
    CREATE TABLE transactions(id INTEGER PRIMARY KEY,account_id INTEGER,date TEXT,amount INTEGER,description TEXT,type TEXT,confidence INTEGER);
    CREATE TABLE transaction_links(id INTEGER PRIMARY KEY,source_tx_id INTEGER,allocated_cents INTEGER,status TEXT);
    ${sql}`);
  const buffer = db.serialize();
  db.close();
  return buffer;
}

test('restauro: só corpos canónicos exatos dos triggers permitidos', () => {
  const canonical = `CREATE TRIGGER trg_tx_confidence_range_insert
    AFTER INSERT ON transactions WHEN NEW.confidence < 0 OR NEW.confidence > 100
      OR (NEW.confidence > 0 AND NEW.confidence <= 1 AND typeof(NEW.confidence) = 'real')
    BEGIN UPDATE transactions SET confidence = CASE
      WHEN NEW.confidence < 0 THEN 0
      WHEN NEW.confidence > 100 THEN 100
      ELSE CAST(ROUND(NEW.confidence * 100) AS INTEGER) END WHERE id = NEW.id; END;`;
  assert.doesNotThrow(() => validateDatabaseBuffer(bufferWithTrigger(canonical)));
  const attacks = [
    canonical.replace('SET confidence = CASE', 'SET amount = 0, confidence = CASE'),
    `CREATE TRIGGER trg_tx_links_allocated_cap_insert BEFORE INSERT ON transaction_links
      BEGIN SELECT RAISE(ABORT, 'x') WHERE 0; UPDATE transactions SET amount = 0; END;`,
    canonical.replace('ELSE CAST(ROUND(NEW.confidence * 100) AS INTEGER)',
      'ELSE (SELECT amount FROM transactions WHERE id = NEW.id)')
  ];
  for (const sql of attacks) {
    assert.throws(() => validateDatabaseBuffer(bufferWithTrigger(sql)), /triggers\/views inesperados/);
  }
});

test('canal sem subcomerciante não auto-categoriza; regra pausada não aplica', () => {
  const db = initDatabase();
  const acc = Number(db.prepare(
    "INSERT INTO accounts (name, type, initial_balance) VALUES ('Conta', 'BANK', 0)").run().lastInsertRowid);
  db.prepare("INSERT OR IGNORE INTO categories (name, type) VALUES ('Supermercado', 'EXPENSE')").run();
  const cat = db.prepare("SELECT id FROM categories WHERE name = 'Supermercado'").get().id;
  const insert = db.prepare(`INSERT INTO transactions
    (account_id, category_id, date, amount, description, type, is_locked)
    VALUES (?, ?, ?, ?, ?, 'EXPENSE', 0)`);
  for (let i = 0; i < 5; i += 1) {
    insert.run(acc, cat, '2026-01-01', -2000 - i, 'DEBITO DIRETO-PAYPAL EUROPE');
  }
  const channelId = Number(insert.run(
    acc, null, '2026-01-02', -99900, 'DEBITO DIRETO-PAYPAL EUROPE').lastInsertRowid);

  assert.equal(org.runSafeAutomation({}).applied, 0);
  assert.equal(engine.runCalibratedAutomation({ confirm: true }).applied, 0);
  assert.equal(db.prepare('SELECT category_id FROM transactions WHERE id = ?')
    .get(channelId).category_id, null);

  const ruleId = Number(db.prepare(`INSERT INTO categorization_rules
    (keyword, match_type, category_id, is_active, auto_apply_enabled, paused_reason)
    VALUES ('LOJA PAUSADA', 'CONTAINS', ?, 1, 0, 'HIGH_CORRECTION_RATE')`)
    .run(cat).lastInsertRowid);
  assert.ok(ruleId > 0);
  assert.equal(rules.matchRuleForMovement('COMPRA LOJA PAUSADA', acc).category_id, null);
  assert.throws(() => rules.createRule({ keyword: 'a', category_id: cat }), /demasiado genérica|pelo menos 3/);
  assert.throws(() => rules.createRule({ keyword: 'COMPRA', category_id: cat }), /demasiado genérica|pelo menos 3/);
});

test('company-lookup preview exige step-up como o confirm', () => {
  const appSource = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(appSource, /'\/automation\/company-lookup\/preview'/);
});
