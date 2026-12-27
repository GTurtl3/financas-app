// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rootDir = path.resolve(backendDir, '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-pr4-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const org = await import('../src/services/organizationService.js');
const { createApp } = await import('../src/app.js');

// Triagem em volume realista (5400): 4 filas, contador principal sem
// enriquecimento, classificar grupo 5200 + regra opt-in + undo atómico,
// reconciliação por checkpoints via API. Invariantes COUNT/SUM sempre.
test('triagem 5400: filas honestas, lote+undo, regra opt-in, checkpoints API', async (t) => {
  const db = initDatabase();
  const accA = Number(db.prepare("INSERT INTO accounts (name, type, initial_balance) VALUES ('Conta A', 'BANK', 0)").run().lastInsertRowid);
  const accB = Number(db.prepare("INSERT INTO accounts (name, type, initial_balance) VALUES ('Conta B', 'REVOLUT', 0)").run().lastInsertRowid);
  db.prepare("INSERT OR IGNORE INTO categories (name, type) VALUES ('Supermercado', 'EXPENSE')").run();
  const category = db.prepare("SELECT id FROM categories WHERE name = 'Supermercado'").get().id;
  db.prepare("INSERT INTO tags (name) VALUES ('MB WAY')").run();
  db.prepare("INSERT INTO people (name, type, match_keywords) VALUES ('Maria Exemplo', 'PERSON', 'MARIA EXEMPLO')").run();
  const insert = db.prepare(`INSERT INTO transactions
    (account_id, category_id, date, amount, description, type) VALUES (?, ?, ?, ?, ?, ?)`);
  db.transaction(() => {
    for (let i = 0; i < 5200; i += 1) {
      const date = new Date(Date.UTC(2012, 0, 1 + i)).toISOString().slice(0, 10);
      insert.run(accA, null, date, -100, 'MERCADO CENTRAL LISBOA', 'EXPENSE');
    }
    for (let i = 0; i < 3; i += 1) insert.run(accA, null, '2026-01-16', -250, 'PADARIA PEQUENA', 'EXPENSE');
    for (let i = 0; i < 50; i += 1) insert.run(accA, category, '2026-01-10', -1000 - i, 'MB WAY PAGAMENTO', 'EXPENSE');
    for (let i = 0; i < 30; i += 1) insert.run(accA, category, '2026-01-11', -2000 - i, 'MARIA EXEMPLO', 'EXPENSE');
    for (let i = 0; i < 10; i += 1) {
      insert.run(accA, null, '2026-01-12', -(5000 + i * 100), 'TRF PARA OUTRA CONTA', 'EXPENSE');
      insert.run(accB, null, '2026-01-12', 5000 + i * 100, 'TRF DE OUTRA CONTA', 'INCOME');
    }
    for (let i = 0; i < 5; i += 1) insert.run(accA, null, '2026-01-13', -700, 'TRF PAGAMENTO SERVICO', 'EXPENSE');
    for (let i = 0; i < 6; i += 1) insert.run(accA, category, '2026-01-14', -1234, 'CAFE DUPLICADO', 'EXPENSE');
    for (let i = 0; i < 86; i += 1) {
      insert.run(accA, category, `2026-02-${String(1 + (i % 28)).padStart(2, '0')}`, -300 - i * 7, 'COMPRA ROTINA', 'EXPENSE');
    }
    const quarantine = db.prepare(`INSERT INTO import_quarantine
      (account_id, date, amount, description, external_hash, reason) VALUES (?, '2026-01-01', -100, 'DUP', ?, 'EXACT_HASH')`);
    for (let i = 0; i < 4; i += 1) quarantine.run(accA, `h-pr4-${i}`);
  })();
  const invariant = () => db.prepare('SELECT COUNT(*) AS n, SUM(amount) AS s FROM transactions').get();
  const before = invariant();
  assert.equal(before.n, 5400);

  const triage = org.getTriageQueues();
  const q = triage.queues;
  assert.equal(q.uncategorized.count, 5228);
  assert.ok(q.uncategorized.impact_cents >= 5200 * 100);
  assert.equal(q.transfers.pair_count, 10);
  assert.equal(q.transfers.unpaired_trf_count, 5);
  assert.equal(q.transfers.count, 15);
  assert.equal(q.transfers.impact_cents, 54500 + 5 * 700);
  assert.equal(q.quarantine_duplicates.quarantine_pending, 4);
  assert.equal(q.quarantine_duplicates.duplicate_pairs, 6); // 3 café + 1 padaria + 2 TRF
  assert.equal(q.quarantine_duplicates.count, 10);
  assert.equal(q.enrichment.count, 80);
  assert.equal(q.enrichment.tag_only_count, 50);
  assert.equal(q.enrichment.person_count, 30);
  assert.equal(q.enrichment.collapsed_by_default, true);
  assert.equal(q.enrichment.included_in_main_count, false);
  // Principal: 5228 sem categoria (pares/TRF já dentro) + 6 duplicados
  // categorizados + 4 quarentena. Enriquecimento (80) fora.
  assert.equal(triage.main_action_count, 5228 + 6 + 4);

  const bigGroup = q.uncategorized.groups.find((g) => g.count === 5200);
  assert.ok(bigGroup, 'grupo de 5200 presente');
  assert.equal(bigGroup.total_cents, -520000);
  assert.equal(bigGroup.impact_cents, 520000);

  const preview = org.previewClassifyGroup({
    entity_key: bigGroup.entity_key, category_id: category, create_rule: true
  });
  assert.equal(preview.affects_count, 5200);
  assert.equal(preview.incompatible_count, 0);
  assert.equal(preview.rule_preview.existing_rule, false);
  assert.equal(preview.rule_preview.matching_uncategorized_outside_group, 0);

  assert.throws(
    () => org.classifyUncategorizedGroup({
      entity_key: bigGroup.entity_key, category_id: category, expected_count: 5199
    }),
    (error) => error.status === 409 || error.statusCode === 409);

  // Sem regra por defeito: classificar não cria regra.
  const rulesBefore = db.prepare('SELECT COUNT(*) AS n FROM categorization_rules').get().n;
  const applied = org.classifyUncategorizedGroup({
    entity_key: bigGroup.entity_key, category_id: category, expected_count: 5200
  });
  assert.equal(applied.applied, 5200);
  assert.equal(applied.rule_created, false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM categorization_rules').get().n, rulesBefore);
  assert.equal(db.prepare(
    'SELECT COUNT(*) AS n FROM transactions WHERE category_id = ? AND is_locked = 1'
  ).get(category).n >= 5200, true);
  assert.deepEqual(invariant(), before);
  assert.equal(org.getTriageQueues().queues.uncategorized.count, 28);

  org.undoOrganizationBatch(applied.batch_id);
  assert.equal(org.getTriageQueues().queues.uncategorized.count, 5228);
  assert.deepEqual(invariant(), before);

  // Regra só opt-in; undo atómico remove regra e repõe o grupo.
  const withRule = org.classifyUncategorizedGroup({
    entity_key: bigGroup.entity_key, category_id: category,
    create_rule: true, expected_count: 5200
  });
  assert.equal(withRule.rule_created, true);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM categorization_rules').get().n, rulesBefore + 1);
  org.undoOrganizationBatch(withRule.batch_id);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM categorization_rules').get().n, rulesBefore);
  assert.equal(org.getTriageQueues().queues.uncategorized.count, 5228);
  assert.deepEqual(invariant(), before);

  // API: triagem, preview, classificar grupo pequeno, checkpoint.
  const app = createApp({ auth: { databasePath: process.env.DB_PATH, disabled: true } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const json = (method, body) => ({
    method, headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });

  const apiTriage = await (await fetch(`${base}/automation/triage`)).json();
  assert.equal(apiTriage.main_action_count, triage.main_action_count);
  assert.equal(apiTriage.queues.enrichment.count, 80);

  const smallGroup = apiTriage.queues.uncategorized.groups.find((g) => g.count === 3);
  const apiPreview = await (await fetch(`${base}/automation/triage/classify-preview`,
    json('POST', { entity_key: smallGroup.entity_key, category_id: category }))).json();
  assert.equal(apiPreview.affects_count, 3);
  assert.equal(apiPreview.create_rule, false);
  const apiClassify = await (await fetch(`${base}/automation/triage/classify-group`,
    json('POST', {
      entity_key: smallGroup.entity_key, category_id: category, expected_count: 3
    }))).json();
  assert.equal(apiClassify.applied, 3);
  const apiUndo = await (await fetch(`${base}/automation/undo/${apiClassify.batch_id}`,
    json('POST', {}))).json();
  assert.equal(apiUndo.undone, 3);
  assert.deepEqual(invariant(), before);

  // Reconciliação: divergência de 1 cêntimo, depois intervalo a zero.
  const sumA = db.prepare('SELECT SUM(amount) AS s FROM transactions WHERE account_id = ?').get(accA).s;
  const checkpoint = await (await fetch(`${base}/accounts/${accA}/checkpoints`,
    json('POST', { balance_cents: sumA + 1, checkpoint_date: '2026-12-31' }))).json();
  assert.equal(checkpoint.divergence_cents, 1);
  assert.equal(checkpoint.is_reconciled, 0);
  const second = await (await fetch(`${base}/accounts/${accA}/checkpoints`,
    json('POST', { balance_cents: sumA + 1, checkpoint_date: '2027-01-31' }))).json();
  assert.equal(second.divergence_cents, 0);
  assert.equal(second.is_reconciled, 1);
  const listed = await (await fetch(`${base}/accounts/${accA}/checkpoints`)).json();
  assert.equal(listed.length, 2);
  assert.deepEqual(invariant(), before);
});

test('UI triagem/reconciliação: só Ui*, enriquecimento colapsado, regra opt-in', () => {
  const triageUi = fs.readFileSync(
    path.join(rootDir, 'frontend/src/components/maintenance/TriageQueues.vue'), 'utf-8');
  for (const component of ['UiBatchList', 'UiModal', 'UiBadge', 'UiButton', 'UiEmptyState', 'UiErrorState', 'UiSelect']) {
    assert.match(triageUi, new RegExp(component), component);
  }
  assert.doesNotMatch(triageUi, /<button|<input|<select/);
  assert.match(triageUi, /enrichmentOpen = ref\(false\)/);
  // ADR 006: lógica de classificação extraída para useTriageClassify.
  const classify = fs.readFileSync(
    path.join(rootDir, 'frontend/src/composables/useTriageClassify.js'), 'utf-8');
  assert.match(classify, /previewRule\.value = false/);
  assert.match(triageUi, /BalanceReconcilePanel/);

  const panel = fs.readFileSync(
    path.join(rootDir, 'frontend/src/components/maintenance/BalanceReconcilePanel.vue'), 'utf-8');
  assert.match(panel, /Confirmar Saldo com o Banco/);
  assert.match(panel, /createCheckpoint/);
  assert.match(panel, /listCheckpoints/);
  assert.doesNotMatch(panel, /<button|<input|<select/);

  const accountsTab = fs.readFileSync(
    path.join(rootDir, 'frontend/src/components/settings/AccountsSettingsTab.vue'), 'utf-8');
  assert.match(accountsTab, /BalanceReconcilePanel/);
  const accountService = fs.readFileSync(
    path.join(rootDir, 'frontend/src/services/accountService.js'), 'utf-8');
  assert.match(accountService, /\/checkpoints/);

  // PR6A: lógica do backlog extraída para useUncategorizedGroups (regra opt-in).
  const modal = fs.readFileSync(
    path.join(rootDir, 'frontend/src/composables/useUncategorizedGroups.js'), 'utf-8');
  assert.match(modal, /bulkCreateRule = ref\(false\)/);
  assert.doesNotMatch(`${triageUi}\n${panel}`, /\b(tela|arquivo|celular)\b/i);
});
