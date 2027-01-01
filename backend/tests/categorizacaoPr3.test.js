// Categorização PR3: motor calibrado, ML local, backtest e API.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-cat3-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const engine = await import('../src/services/calibratedAutomationService.js');
const { buildOpenApiSpec, requiredScope } = await import('../src/docs/openapi.js');

test('Laplace + margem de ambiguidade <15pp', () => {
  assert.equal(engine.laplaceConfidence(3, 3), 80);
  assert.equal(engine.laplaceConfidence(95, 100), 94);
  assert.equal(engine.laplaceConfidence(1000, 1000), 95);
  const scored = engine.scoreCandidates([
    { category_id: 1, confidence: 80 }, { category_id: 2, confidence: 70 }]);
  assert.equal(scored.ambiguous, true);
  assert.equal(engine.scoreCandidates([
    { category_id: 1, confidence: 90 }, { category_id: 2, confidence: 70 }]).ambiguous, false);
});

test('matriz risco/valor substitui teto plano', () => {
  assert.equal(engine.riskDecision('BANK_FEE_INTEREST', -20000, 92).auto, true);
  assert.equal(engine.riskDecision('BANK_FEE_INTEREST', -30000, 99).auto, false);
  assert.equal(engine.riskDecision('SALARY_INCOME', 250000, 95).auto, true);
  assert.equal(engine.riskDecision('MERCHANT_EXPENSE', -5000, 90).auto, true);
  assert.equal(engine.riskDecision('MERCHANT_EXPENSE', -20000, 90).auto, false);
  assert.equal(engine.riskDecision('MERCHANT_EXPENSE', -60000, 99).auto, false);
  assert.equal(engine.riskDecision('MERCHANT_EXPENSE', -60000, 99, { allowLarge: true }).auto, false); // flag do cliente ignorada
  assert.equal(engine.riskDecision('OWN_INTERNAL_TRANSFER', -900000, 95).auto, true);
});

test('Naive Bayes local: teto 84, aprende só de bloqueados', () => {
  const rows = [];
  for (let i = 0; i < 20; i += 1) {
    rows.push({ description: 'COMPRA CONTINENTE', category_id: 1 });
    rows.push({ description: 'COMPRA GALP', category_id: 2 });
  }
  const model = engine.trainNaiveBayes(rows);
  const pred = engine.predictNaiveBayes(model, 'COMPRA CONTINENTE LISBOA');
  assert.equal(pred.category_id, 1);
  assert.ok(pred.confidence <= 84);
  assert.equal(engine.predictNaiveBayes(model, 'TRF MBWAY'), null);
});

test('backtest: cold start e temporal 70/30', () => {
  assert.equal(engine.backtestRows([]).status, 'INSUFFICIENT_LOCKED_DATA');
  const rows = [];
  for (let i = 0; i < 100; i += 1) {
    rows.push({
      id: i + 1, date: `2026-${String((i % 12) + 1).padStart(2, '0')}-01`,
      amount: -1000, description: i % 2 ? 'COMPRA GALP' : 'COMPRA CONTINENTE',
      category_id: i % 2 ? 2 : 1
    });
  }
  const result = engine.backtestRows(rows);
  assert.equal(result.status, 'OK');
  assert.equal(result.precision, 1);
  assert.ok(result.coverage > 0.9);
  assert.equal(result.false_positive_cents, 0);
});

test('run calibrado: circuit breaker, exceções cursor, auto-pause, undo', () => {
  const db = initDatabase();
  const acc = Number(db.prepare(
    "INSERT INTO accounts (name, type, initial_balance) VALUES ('Conta', 'BANK', 0)").run().lastInsertRowid);
  const catId = db.prepare("SELECT id FROM categories WHERE name = 'Supermercado'").get()?.id
    || Number(db.prepare(
      "INSERT INTO categories (name, type) VALUES ('Supermercado', 'EXPENSE')").run().lastInsertRowid);
  const insert = db.prepare(`INSERT INTO transactions
    (account_id, category_id, date, amount, description, type, is_locked)
    VALUES (?, ?, ?, ?, ?, 'EXPENSE', ?)`);
  db.transaction(() => {
    for (let i = 0; i < 5; i += 1) insert.run(acc, catId, '2026-01-01', -2000, 'COMPRA PINGO DOCE', 1);
    for (let i = 0; i < 250; i += 1) {
      const date = new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10);
      insert.run(acc, null, date, -1000, 'COMPRA PINGO DOCE', 0);
    }
    insert.run(acc, null, '2026-02-01', -50000, 'TRF MBWAY', 0);
  })();
  const before = db.prepare('SELECT COUNT(*) AS n, SUM(amount) AS s FROM transactions').get();

  const dry = engine.runCalibratedAutomation({});
  assert.equal(dry.status, 'NEEDS_CONFIRMATION');
  assert.equal(dry.applied, 0);
  assert.ok(dry.eligible > 200);

  const exceptions = engine.getExceptions({ limit: 1 });
  assert.ok(exceptions.total_groups >= 2);
  assert.ok(exceptions.next_cursor);
  const page2 = engine.getExceptions({ cursor: exceptions.next_cursor, limit: 1 });
  assert.notEqual(page2.exceptions[0].group_key, exceptions.exceptions[0].group_key);

  const applied = engine.runCalibratedAutomation({ confirm: true });
  assert.equal(applied.status, 'APPLIED');
  assert.equal(applied.applied, 250);
  assert.ok(applied.run_id);
  const after = db.prepare('SELECT COUNT(*) AS n, SUM(amount) AS s FROM transactions').get();
  assert.deepEqual(after, before);

  const undone = engine.undoRun(applied.run_id);
  assert.equal(undone.undone, 250);
  assert.equal(db.prepare(
    'SELECT COUNT(*) AS n FROM transactions WHERE category_id IS NULL').get().n, 251);

  // Auto-pause: 2 correções pausam a regra.
  const ruleId = Number(db.prepare(`INSERT INTO categorization_rules
    (keyword, match_type, category_id, is_active) VALUES ('LOJA X', 'CONTAINS', ?, 1)`)
    .run(catId).lastInsertRowid);
  const txId = db.prepare('SELECT id FROM transactions LIMIT 1').get().id;
  for (let i = 0; i < 2; i += 1) {
    db.prepare(`INSERT INTO classification_feedback
      (transaction_id, normalized_key, rule_id, feedback_type)
      VALUES (?, 'LOJA X', ?, 'CORRECTED')`).run(txId, ruleId);
  }
  assert.deepEqual(engine.autoPauseRules(db), [ruleId]);
  const rule = db.prepare('SELECT * FROM categorization_rules WHERE id = ?').get(ruleId);
  assert.equal(rule.auto_apply_enabled, 0);
  assert.equal(rule.paused_reason, 'HIGH_CORRECTION_RATE');

  const metrics = engine.getAutomationMetrics();
  assert.equal(metrics.paused_rules, 1);
  assert.ok(metrics.categorized_pct < 5);
  assert.equal(engine.getBacktest().status, 'INSUFFICIENT_LOCKED_DATA');
});

test('OpenAPI PR3: rotas e scopes (run/group-decision sessão)', () => {
  const spec = buildOpenApiSpec();
  for (const p of ['/automation/run', '/automation/exceptions', '/automation/group-decision',
    '/automation/backtest', '/automation/metrics', '/automation/runs/{id}/undo']) {
    assert.ok(spec.paths[p], p);
  }
  assert.equal(requiredScope('post', '/automation/run'), 'session');
  assert.equal(requiredScope('post', '/automation/group-decision'), 'session');
  assert.equal(requiredScope('get', '/automation/backtest'), 'write');
});

test('Naive Bayes: peso 0.5 de categorizados por regra também treina', () => {
  const rows = [];
  for (let i = 0; i < 10; i += 1) {
    rows.push({ description: 'COMPRA CONTINENTE', category_id: 1, weight: 0.5 });
    rows.push({ description: 'COMPRA GALP', category_id: 2, weight: 0.5 });
  }
  const model = engine.trainNaiveBayes(rows);
  assert.equal(model.totalDocs, 10);
  assert.equal(engine.predictNaiveBayes(model, 'COMPRA GALP PORTO').category_id, 2);
});

test('Naive Bayes: features estruturais e opaco sem categoria', () => {
  const rows = [];
  for (let i = 0; i < 20; i += 1) {
    rows.push({ description: 'COMPRA LOJA EXEMPLO', amount: -2000, category_id: 1 });
    rows.push({ description: 'TRF LOJA EXEMPLO', amount: -2000, category_id: 2 });
  }
  const model = engine.trainNaiveBayes(rows);
  assert.equal(engine.predictNaiveBayes(model,
    { description: 'COMPRA LOJA EXEMPLO', amount: -2000 }).category_id, 1);
  assert.equal(engine.predictNaiveBayes(model,
    { description: 'TRF LOJA EXEMPLO', amount: -2000 }).category_id, 2);
  assert.equal(engine.predictNaiveBayes(model,
    { description: 'COB REC 12345 678', amount: -2000 }), null);
});

test('grupo opaco por entidade é decidível e export aprendizagem removido', () => {
  const db = initDatabase();
  const acc = db.prepare("SELECT id FROM accounts LIMIT 1").get().id;
  const catId = db.prepare("SELECT id FROM categories WHERE name = 'Casa e Serviços'").get().id;
  const insert = db.prepare(`INSERT INTO transactions
    (account_id, category_id, date, amount, description, type, is_locked)
    VALUES (?, NULL, '2026-03-01', -3000, ?, 'EXPENSE', 0)`);
  for (let i = 0; i < 3; i += 1) insert.run(acc, `COB REC 12345 ${100 + i}`);
  const exc = engine.getExceptions({ limit: 50 }).exceptions
    .find((g) => g.group_key === 'OPACO COB REC 12345');
  assert.ok(exc);
  assert.equal(exc.count, 3);
  const decided = engine.groupDecision({
    group_key: exc.group_key, category_id: catId, expected_count: 3, create_rule: true });
  assert.equal(decided.applied, 3);
  assert.ok(db.prepare(
    "SELECT id FROM categorization_rules WHERE keyword = 'COB REC 12345'").get());
  assert.equal(buildOpenApiSpec().paths['/automation/learning-export'], undefined);
});
