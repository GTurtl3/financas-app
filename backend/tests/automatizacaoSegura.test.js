// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-auto-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const org = await import('../src/services/organizationService.js');
const { createApp } = await import('../src/app.js');
const { buildOpenApiSpec } = await import('../src/docs/openapi.js');

// Automatização segura em volume realista: só >=95% sem ambiguidade,
// sinal compatível, sem categoria, não bloqueado e abaixo de 1000 EUR.
test('automatizar agora: alta confiança, exceções, aprender opt-in e undo', async (t) => {
  const db = initDatabase();
  const acc = Number(db.prepare("INSERT INTO accounts (name, type, initial_balance) VALUES ('Conta', 'BANK', 0)").run().lastInsertRowid);
  const cat = {};
  for (const [name, type] of [['Supermercado', 'EXPENSE'], ['Restauração', 'EXPENSE'], ['Transportes', 'EXPENSE'], ['Salário', 'INCOME']]) {
    db.prepare('INSERT OR IGNORE INTO categories (name, type) VALUES (?, ?)').run(name, type);
    cat[name] = db.prepare('SELECT id FROM categories WHERE name = ?').get(name).id;
  }
  db.prepare(`INSERT INTO categorization_rules (keyword, match_type, category_id, priority, is_active)
    VALUES ('EMPRESA XYZ', 'CONTAINS', ?, 5, 1)`).run(cat['Salário']);
  const insert = db.prepare(`INSERT INTO transactions
    (account_id, category_id, date, amount, description, type, is_locked)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const ids = {};
  db.transaction(() => {
    for (let i = 0; i < 5; i += 1) insert.run(acc, cat.Supermercado, '2026-01-01', -2000 - i, 'COMPRA PINGO DOCE', 'EXPENSE', 0);
    for (let i = 0; i < 5400; i += 1) {
      const date = new Date(Date.UTC(2012, 0, 1 + i)).toISOString().slice(0, 10);
      insert.run(acc, null, date, -1000, 'COMPRA PINGO DOCE', 'EXPENSE', 0);
    }
    for (let i = 0; i < 3; i += 1) {
      insert.run(acc, cat.Transportes, '2026-01-02', -900, 'COMPRA LOJA AMBIGUA', 'EXPENSE', 0);
      insert.run(acc, cat['Restauração'], '2026-01-03', -900, 'COMPRA LOJA AMBIGUA', 'EXPENSE', 0);
    }
    ids.ambiguous = Number(insert.run(acc, null, '2026-01-04', -900, 'COMPRA LOJA AMBIGUA', 'EXPENSE', 0).lastInsertRowid);
    ids.large = Number(insert.run(acc, null, '2026-01-04', -150000, 'COMPRA PINGO DOCE', 'EXPENSE', 0).lastInsertRowid);
    ids.locked = Number(insert.run(acc, null, '2026-01-04', -1000, 'COMPRA PINGO DOCE', 'EXPENSE', 1).lastInsertRowid);
    ids.positive = Number(insert.run(acc, null, '2026-01-04', 1000, 'COMPRA PINGO DOCE', 'INCOME', 0).lastInsertRowid);
    ids.knownOnly = Number(insert.run(acc, null, '2026-01-04', -1000, 'COMPRA LIDL', 'EXPENSE', 0).lastInsertRowid);
    ids.rule = Number(insert.run(acc, null, '2026-01-04', 50000, 'TRF EMPRESA XYZ', 'INCOME', 0).lastInsertRowid);
  })();
  const invariant = () => db.prepare('SELECT COUNT(*) AS n, SUM(amount) AS s FROM transactions').get();
  const before = invariant();
  assert.ok(before.n >= 5400);
  const categoriesBefore = db.prepare('SELECT COUNT(*) AS n FROM categories').get().n;
  const rulesBefore = db.prepare('SELECT COUNT(*) AS n FROM categorization_rules').get().n;

  const result = org.runSafeAutomation({ learn: true });
  assert.equal(result.applied, 5401); // 5400 histórico+conhecido + 1 regra explícita
  assert.equal(result.remaining_uncategorized, 5);
  assert.equal(result.exceptions.large_amount, 1);
  assert.equal(result.exceptions.locked, 1);
  assert.ok(result.exceptions.below_threshold >= 2);
  assert.ok(result.batch_id);
  assert.ok(result.learned_rules >= 1 && result.learned_rules <= 25);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM categories').get().n, categoriesBefore);
  assert.deepEqual(invariant(), before);
  for (const id of Object.values(ids)) {
    if (id === ids.rule) continue;
    assert.equal(db.prepare('SELECT category_id FROM transactions WHERE id = ?').get(id).category_id, null);
  }
  assert.equal(db.prepare('SELECT category_id FROM transactions WHERE id = ?').get(ids.rule).category_id, cat['Salário']);
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM transactions
    WHERE category_id = ? AND is_locked = 0 AND classification_source = 'auto'`).get(cat.Supermercado).n, 5400);

  org.undoOrganizationBatch(result.batch_id);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE category_id IS NULL').get().n, 5406);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM categorization_rules').get().n, rulesBefore);
  assert.deepEqual(invariant(), before);

  // Sem aprender por defeito e via API /api/v1 + OpenAPI.
  const app = createApp({ auth: { databasePath: process.env.DB_PATH, disabled: true } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const response = await fetch(`${base}/automation/run-safe`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
  });
  assert.equal(response.status, 200);
  const apiResult = await response.json();
  assert.equal(apiResult.applied, 5401);
  assert.equal(apiResult.learned_rules, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM categorization_rules').get().n, rulesBefore);
  const spec = buildOpenApiSpec();
  assert.ok(spec.paths['/automation/run-safe']?.post);
  assert.equal(spec.paths['/automation/run-safe'].post['x-min-scope'], 'session');
});
