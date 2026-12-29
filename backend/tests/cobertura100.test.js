// Cobertura rumo a 100%: histórico por pessoa, variante de comerciante
// e entradas determinísticas. Sintético, sem dados reais; faixa de
// revisão nunca auto-aplica.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fin-cob-')), 'financas.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const { computeAllSuggestions } = await import('../src/services/organization/suggestions.js');
const { runCalibratedAutomation } = await import('../src/services/calibratedAutomationService.js');

test('pessoa/variante/entradas sugerem sem auto-aplicar o incerto', () => {
  const db = initDatabase();
  const acc = Number(db.prepare(
    "INSERT INTO accounts (name, type, initial_balance) VALUES ('Conta', 'BANK', 0)").run().lastInsertRowid);
  const catId = (name) => db.prepare('SELECT id FROM categories WHERE name = ?').get(name).id;
  const person = Number(db.prepare(
    "INSERT INTO people (name, type, match_keywords) VALUES ('Senhorio Recorrente', 'PERSON', 'SENHORIO EXEMPLO')").run().lastInsertRowid);
  const insert = db.prepare(`INSERT INTO transactions
    (account_id, category_id, person_id, date, amount, description, type, is_locked)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  let day = 0;
  const date = () => new Date(Date.UTC(2025, 0, 1 + day++)).toISOString().slice(0, 10);
  // Renda consistente à mesma pessoa (3x Casa e Serviços).
  for (let i = 0; i < 3; i += 1) {
    insert.run(acc, catId('Casa e Serviços'), person, date(), -65000, 'TRF SENHORIO RECORRENTE', 'EXPENSE', 1);
  }
  // Comerciante consistente; alvo é variante com token extra.
  for (let i = 0; i < 3; i += 1) {
    insert.run(acc, catId('Restaurantes e Cafés'), null, date(), -1200, 'COMPRA CANTINA DO RIO', 'EXPENSE', 1);
  }
  const targets = {
    rent: Number(insert.run(acc, null, null, date(), -65000, 'TRF SENHORIO RECORRENTE', 'EXPENSE', 0).lastInsertRowid),
    variant: Number(insert.run(acc, null, null, date(), -1500, 'COMPRA CANTINA DO RIO NORTE', 'EXPENSE', 0).lastInsertRowid),
    pension: Number(insert.run(acc, null, null, date(), 90000, 'PENSAO SEGURANCA SOCIAL', 'INCOME', 0).lastInsertRowid),
    refund: Number(insert.run(acc, null, null, date(), 3000, 'ANULACAO COMPRA LOJA', 'INCOME', 0).lastInsertRowid),
    fees: Number(insert.run(acc, null, null, date(), 50000, 'HONORARIOS CLIENTE', 'INCOME', 0).lastInsertRowid),
    unknown: Number(insert.run(acc, null, null, date(), -2000, 'COMPRA XYZABC DESCONHECIDA', 'EXPENSE', 0).lastInsertRowid)
  };
  const byId = new Map(computeAllSuggestions().allSuggestions.map((s) => [s.transaction_id, s]));
  assert.equal(byId.get(targets.rent)?.category_id, catId('Casa e Serviços'));
  assert.ok(byId.get(targets.rent)?.reasons.some((r) => ['PERSON_HISTORY', 'HISTORY'].includes(r)));
  assert.equal(byId.get(targets.variant)?.category_id, catId('Restaurantes e Cafés'));
  assert.ok(byId.get(targets.variant)?.reasons.includes('MERCHANT_VARIANT'));
  assert.equal(byId.get(targets.pension)?.category_id, catId('Outros Rendimentos'));
  assert.equal(byId.get(targets.refund)?.category_id, catId('Reembolsos e Partilhas'));
  assert.equal(byId.get(targets.fees)?.category_id, catId('Trabalho e Negócio'));
  assert.equal(byId.get(targets.unknown)?.category_id ?? null, null, 'desconhecido abstém');
  const auto = runCalibratedAutomation({});
  const rentAfter = db.prepare('SELECT category_id FROM transactions WHERE id = ?').get(targets.rent);
  assert.equal(rentAfter.category_id, null, 'histórico pessoa não auto-aplica');
  console.log(`cobertura100: sugestões ${Object.values(targets).filter((id) => byId.get(id)?.category_id).length}/6, auto ${auto.applied}`);
});

test('auditoria de regras: preview salário/seguro, pausa confirmada e undo', async () => {
  const db = initDatabase();
  const cat = (name) => db.prepare('SELECT id FROM categories WHERE name = ?').get(name).id;
  const insertRule = db.prepare(`INSERT INTO categorization_rules
    (keyword, match_type, category_id, origin) VALUES (?, 'CONTAINS', ?, 'LEARNED')`);
  const salaryRule = Number(insertRule.run('VENCIMENTO EMPRESA', cat('Transferências entre Pessoas')).lastInsertRowid);
  insertRule.run('MARIA EXEMPLO', cat('Transferências entre Pessoas'));
  const { auditSuspiciousRules, pauseSuspiciousRules } = await import('../src/services/rulesAuditService.js');
  const audit = auditSuspiciousRules();
  assert.equal(audit.total, 1);
  assert.equal(audit.rules[0].rule_id, salaryRule);
  assert.equal(audit.rules[0].suggested_category_name, 'Salário e Trabalho');
  assert.throws(() => pauseSuspiciousRules({ rule_ids: [salaryRule] }), /Confirma/);
  const paused = pauseSuspiciousRules({ confirm: true, rule_ids: [salaryRule] });
  assert.equal(db.prepare('SELECT auto_apply_enabled FROM categorization_rules WHERE id = ?')
    .get(salaryRule).auto_apply_enabled, 0);
  const { undoCleanupAction } = await import('../src/services/cleanupService.js');
  undoCleanupAction(paused.batch_id);
  assert.equal(db.prepare('SELECT auto_apply_enabled FROM categorization_rules WHERE id = ?')
    .get(salaryRule).auto_apply_enabled, 1);
});

test('entidades/pessoas/recorrentes: legal forms, alias, truncado, cadência', async () => {
  const { merchantKey } = await import('../src/utils/merchant.js');
  assert.equal(merchantKey('COMPRA CANTINA DO RIO LDA'), merchantKey('COMPRA CANTINA DO RIO'));
  assert.equal(merchantKey('PAYPAL EUROPE SARL NETFLIX'), 'NETFLIX');
  const db = initDatabase();
  const acc = db.prepare('SELECT id FROM accounts LIMIT 1').get().id;
  const cat = (name) => db.prepare('SELECT id FROM categories WHERE name = ?').get(name).id;
  db.prepare("INSERT OR IGNORE INTO people (name) VALUES ('Senhorio Recorrente')").run();
  const person = db.prepare("SELECT id FROM people WHERE name = 'Senhorio Recorrente'").get().id;
  db.prepare("INSERT OR IGNORE INTO entity_aliases (person_id, normalized_pattern, match_type) VALUES (?, 'SENHORIO REC', 'STARTS_WITH')").run(person);
  const insert = db.prepare(`INSERT INTO transactions
    (account_id, category_id, person_id, date, amount, description, type, is_locked)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0)`);
  for (let i = 0; i < 3; i += 1) {
    insert.run(acc, cat('Casa e Serviços'), person, `2026-0${i + 1}-05`, -60000, 'TRF SENHORIO RECORRENTE', 'EXPENSE');
    insert.run(acc, cat('Telecomunicações e Subscrições'), null, `2026-0${i + 1}-10`, -1299 - i * 100, 'COMPRA STREAMING EXEMPLO', 'EXPENSE');
  }
  const target = Number(insert.run(acc, null, null, '2026-04-05', -60000, 'TRF MBWAY SENHORIO REC', 'EXPENSE').lastInsertRowid);
  const { computeAllSuggestions } = await import('../src/services/organization/suggestions.js');
  const suggestion = computeAllSuggestions().allSuggestions.find((s) => s.transaction_id === target);
  assert.equal(suggestion?.person_id, person);
  const { findRecurringCandidates } = await import('../src/services/organization/detection.js');
  const txs = db.prepare('SELECT * FROM transactions').all();
  const recurring = findRecurringCandidates(db, txs);
  const streaming = recurring.find((r) => r.keyword.includes('STREAMING'));
  assert.ok(streaming, 'recorrente com variação de montante detetado');
  assert.equal(streaming.periodicity, 'MONTHLY');
  assert.ok(streaming.next_date > streaming.last_date);
  assert.ok(streaming.amount_min <= streaming.amount && streaming.amount <= streaming.amount_max);
});

test('group-decision sem create_rule não cria nem sobrescreve regra', async () => {
  const db = initDatabase();
  const acc = db.prepare('SELECT id FROM accounts LIMIT 1').get().id;
  const cat = (name) => db.prepare('SELECT id FROM categories WHERE name = ?').get(name).id;
  db.prepare(`INSERT INTO transactions (account_id, date, amount, description, type, is_locked)
    VALUES (?, '2026-05-01', -1000, 'COMPRA LOJA DECISAO', 'EXPENSE', 0)`).run(acc);
  const { groupDecision } = await import('../src/services/calibratedAutomationService.js');
  groupDecision({ group_key: 'LOJA DECISAO', category_id: cat('Compras e Vestuário'), expected_count: 1 });
  const rule = db.prepare("SELECT * FROM categorization_rules WHERE keyword LIKE '%DECISAO%'").get();
  assert.equal(rule, undefined);
});
