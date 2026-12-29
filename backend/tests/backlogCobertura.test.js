// Backlog real 4198/806: decompor OUTROS, sub-comerciante de canais,
// léxico PT óbvio e faixas de sugestão claras. Canal/TRF nunca às cegas.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-backlog-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const { merchantKey } = await import('../src/utils/merchant.js');
const { matchPortugueseEntitySpec } = await import('../src/services/automationService.js');
const transactionService = await import('../src/services/transactionService.js');

test('canal com sub-comerciante agrupa pelo comerciante, não pelo canal', () => {
  assert.equal(merchantKey('COMPRA PAYPAL *NETFLIX.COM'), 'NETFLIX');
  assert.equal(merchantKey('COMPRA REVOLUT*AMAZON'), 'AMAZON');
  assert.equal(merchantKey('COMPRA CURVE*CONTINENTE GAIA'), 'CONTINENTE');
  // Sem sub-comerciante: continua canal (nunca categoria às cegas).
  assert.equal(merchantKey('DÉBITO DIRETO-PAYPAL EUROPE S.-5VN222'), 'PAYPAL EUROPE');
  assert.equal(merchantKey('COMPRA ESTRANG*1175 REVOLUT 5763'), 'REVOLUT');
});

test('tokens curtos conhecidos e colados a dígitos saem do OUTROS', () => {
  assert.equal(merchantKey('COMPRA BK17333 GAIA'), 'BK');
  assert.equal(merchantKey('COMPRA BP GAIA'), 'BP');
  assert.equal(merchantKey('PAG CP COMBOIOS'), 'CP COMBOIOS');
  assert.equal(merchantKey('COMPRA CONTINENTE123'), 'CONTINENTE');
  assert.equal(merchantKey('COMPRA *1175 EL CORTE INGLES V NOVA'), 'CORTE INGLES NOVA');
  // Genérico continua sem entidade.
  assert.equal(merchantKey('COMPRA ESTRANG'), '');
  assert.equal(merchantKey('TRF MBWAY'), '');
  assert.equal(merchantKey('PAG SERV ENTIDADE 12345'), '');
});

test('léxico PT óbvio + match mais longo vence', () => {
  const key = (d) => matchPortugueseEntitySpec(d)?.semanticKey;
  assert.equal(key('COMPRA NOS CINEMAS GAIA'), 'LEISURE_TRAVEL'); // não TELECOM
  assert.equal(key('COMPRA UBER EATS'), 'RESTAURANTS');
  assert.equal(key('COMPRA ZARA GAIA'), 'SHOPPING');
  assert.equal(key('DEBITO DIRETO BASIC FIT'), 'HEALTH');
  assert.equal(key('COMPRA PCDIGA'), 'SHOPPING');
  assert.equal(key('DEBITO DIRETO DIGI'), 'TELECOM');
  assert.equal(key('COMPRA E LECLERC'), 'GROCERIES');
  assert.equal(key('COMPRA KFC GAIA'), 'RESTAURANTS');
  assert.equal(key('COMPRA STEAM'), 'LEISURE_TRAVEL');
  assert.equal(key('COMPRA CHURRASQUEIRA CENTRAL'), 'RESTAURANTS');
  assert.equal(key('COMPRA FLIXBUS'), 'TRANSPORT');
  // Multipropósito continua só sugestão 75.
  assert.equal(matchPortugueseEntitySpec('COMPRA EL CORTE INGLES').confidence, 75);
});

test('grupos backlog: OUTROS decomposto e flags decidable/channel', () => {
  const db = initDatabase();
  const acc = Number(db.prepare(
    "INSERT INTO accounts (name, type, initial_balance) VALUES ('Conta', 'BANK', 0)").run().lastInsertRowid);
  const insert = db.prepare(`INSERT INTO transactions
    (account_id, category_id, date, amount, description, type, is_locked)
    VALUES (?, NULL, '2026-01-01', ?, ?, 'EXPENSE', 0)`);
  db.transaction(() => {
    insert.run(acc, -1000, 'COMPRA PAYPAL *NETFLIX.COM');
    insert.run(acc, -1000, 'COMPRA PAYPAL *NETFLIX.COM');
    insert.run(acc, -2000, 'DÉBITO DIRETO-PAYPAL EUROPE S.-5VN222');
    insert.run(acc, -3000, 'COMPRA BK17333 GAIA');
    insert.run(acc, -4000, 'COMPRA ESTRANG');
    insert.run(acc, -5000, 'TRF MBWAY');
  })();
  const { totalUncategorized, groups } = transactionService.getUncategorizedGroups();
  assert.equal(totalUncategorized, 6);
  const byKey = new Map(groups.map((g) => [g.entityKey, g]));
  assert.equal(byKey.get('NETFLIX').count, 2);
  assert.equal(byKey.get('NETFLIX').decidable, true);
  assert.equal(byKey.get('NETFLIX').isChannel, false);
  assert.equal(byKey.get('PAYPAL EUROPE').isChannel, true);
  assert.equal(byKey.get('BK').decidable, true);
  // Opacos e canal inteiro nunca decidíveis em grupo.
  const opaque = groups.filter((g) => !g.decidable);
  assert.equal(opaque.length, 3);
  assert.ok(opaque.every((g) => g.entityKey.startsWith('OUTROS') || g.isChannel));
  assert.equal(groups.reduce((s, g) => s + g.count, 0), 6);
});

test('categorias reais: seed 23, idempotente, apagar não ressuscita', async () => {
  const db = initDatabase();
  const names = db.prepare('SELECT name FROM categories').all().map((r) => r.name);
  for (const name of ['Transferências entre Pessoas', 'Reembolsos e Partilhas',
    'Poupança e Investimento', 'Crédito e Dívidas']) {
    assert.ok(names.includes(name), name);
  }
  assert.equal(names.length, 23);
  const { ensureRealCategories } = await import('../src/db/ensureColumns.js');
  ensureRealCategories(db);
  ensureRealCategories(db);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM categories').get().n, 23);
  db.prepare("DELETE FROM categories WHERE name = 'Crédito e Dívidas'").run();
  ensureRealCategories(db);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM categories').get().n, 22);
  // Repõe para os testes seguintes da mesma BD.
  db.prepare("INSERT INTO categories (name, type, color, icon) VALUES ('Crédito e Dívidas', 'BOTH', '#DC2626', 'landmark')").run();
});

test('TRF pessoa nunca sugere Impostos: sugere Transferências entre Pessoas', async () => {
  const db = initDatabase();
  const acc = db.prepare("SELECT id FROM accounts LIMIT 1").get().id;
  const cat = (name) => db.prepare('SELECT id FROM categories WHERE name = ?').get(name).id;
  const insert = db.prepare(`INSERT INTO transactions
    (account_id, category_id, date, amount, description, type, is_locked)
    VALUES (?, ?, '2026-01-01', ?, ?, 'EXPENSE', 0)`);
  // Histórico errado: Ana Rita categorizada como Impostos várias vezes.
  for (let i = 0; i < 4; i += 1) {
    insert.run(acc, cat('Impostos e Taxas Bancárias'), -2000, 'TRF MBWAY ANA RITA');
  }
  const target = Number(insert.run(acc, null, -2000, 'TRF MBWAY ANA RITA').lastInsertRowid);
  const { computeAllSuggestionsForAutomation } = await import('../src/services/organizationService.js');
  const suggestion = computeAllSuggestionsForAutomation().allSuggestions
    .find((s) => s.transaction_id === target);
  assert.ok(suggestion, 'deve haver sugestão');
  assert.equal(suggestion.category_id, cat('Transferências entre Pessoas'));
  assert.ok(suggestion.reasons.includes('TRANSFER_PEOPLE'));
});

test('faixas de sugestão: ≥80 aplica, 70–79 só seleciona para rever', () => {
  const src = fs.readFileSync(new URL(
    '../../frontend/src/composables/useUncategorizedGroups.js', import.meta.url), 'utf8');
  assert.match(src, /mediumConfidenceGroups/);
  assert.match(src, /selectMediumConfidenceSuggestions/);
  const modal = fs.readFileSync(new URL(
    '../../frontend/src/components/transactions/UncategorizedGroupsModal.vue', import.meta.url), 'utf8');
  assert.match(modal, /70/);
});

test('modal: header/fechar sempre visível; sidebar fixa ao scroll', () => {
  const uiModal = fs.readFileSync(new URL(
    '../../frontend/src/components/ui/UiModal.vue', import.meta.url), 'utf8');
  // Painel não faz scroll inteiro: header shrink-0, corpo overflow-y-auto.
  assert.match(uiModal, /modal-header/);
  assert.match(uiModal, /modal-body/);
  const css = fs.readFileSync(new URL(
    '../../frontend/src/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.modal-panel \{[^}]*flex-col[^}]*overflow-hidden/);
  assert.match(css, /\.modal-header \{[^}]*shrink-0/);
  assert.match(css, /\.modal-body \{[^}]*min-h-0 flex-1 overflow-y-auto/);
  const sidebar = fs.readFileSync(new URL(
    '../../frontend/src/components/layout/AppSidebar.vue', import.meta.url), 'utf8');
  assert.match(sidebar, /sticky top-0[^"]*h-dvh/);
  const layout = fs.readFileSync(new URL(
    '../../frontend/src/components/layout/AppLayout.vue', import.meta.url), 'utf8');
  assert.match(layout, /min-h-0 min-w-0 flex-1 overflow-y-auto/);
});
