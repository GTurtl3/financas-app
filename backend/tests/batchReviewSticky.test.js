// Regressões: sticky expandido sobrepunha conteúdo; cobertura 9% precisa
// de revisão em lote >=70% com preview/confirmação/undo, nunca silencioso.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-batch-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const engine = await import('../src/services/calibratedAutomationService.js');

test('lote >=70%: preview não altera, confirma aplica, undo repõe', () => {
  const db = initDatabase();
  const acc = Number(db.prepare(
    "INSERT INTO accounts (name, type, initial_balance) VALUES ('Conta', 'BANK', 0)").run().lastInsertRowid);
  const cat = (name) => db.prepare('SELECT id FROM categories WHERE name = ?').get(name).id;
  const insert = db.prepare(`INSERT INTO transactions
    (account_id, category_id, date, amount, description, type, is_locked)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);
  db.transaction(() => {
    // Histórico 3/3 (confiança ~94, abaixo do limiar 95 p/ 150 EUR):
    // não auto-aplica no motor, mas entra na revisão em lote.
    for (let i = 0; i < 3; i += 1) insert.run(acc, cat('Supermercado'), '2026-01-01', -15000, 'COMPRA LOJA LOTE', 'EXPENSE', 0);
    insert.run(acc, null, '2026-02-01', -15000, 'COMPRA LOJA LOTE', 'EXPENSE', 0);
    insert.run(acc, null, '2026-02-02', -15000, 'COMPRA LOJA LOTE', 'EXPENSE', 0);
    // Valor grande nunca entra no lote.
    insert.run(acc, null, '2026-02-03', -90000, 'COMPRA LOJA LOTE', 'EXPENSE', 0);
    // Bloqueado nunca é tocado.
    insert.run(acc, null, '2026-02-04', -15000, 'COMPRA LOJA LOTE', 'EXPENSE', 1);
  })();
  const preview = engine.batchReview({});
  assert.equal(preview.status, 'NEEDS_CONFIRMATION');
  assert.equal(preview.applied, 0);
  assert.ok(preview.total_movements >= 2, JSON.stringify(preview));
  assert.equal(db.prepare(
    'SELECT COUNT(*) AS n FROM transactions WHERE category_id IS NULL').get().n, 4,
    'preview não altera nada');
  const applied = engine.batchReview({ confirm: true });
  assert.equal(applied.status, 'APPLIED');
  assert.equal(applied.applied, preview.total_movements);
  assert.ok(applied.run_id);
  const remaining = db.prepare(
    'SELECT COUNT(*) AS n FROM transactions WHERE category_id IS NULL').get().n;
  assert.equal(applied.remaining_uncategorized, remaining);
  assert.ok(remaining >= 2, 'grande + bloqueado ficam por rever');
  engine.undoRun(applied.run_id);
  assert.equal(db.prepare(
    'SELECT COUNT(*) AS n FROM transactions WHERE category_id IS NULL').get().n, 4,
    'undo repõe o lote');
});

test('só barra compacta é sticky; cartões expandidos em fluxo normal', () => {
  const tab = fs.readFileSync(new URL(
    '../../frontend/src/components/maintenance/CleanupAutomationTab.vue', import.meta.url), 'utf8');
  assert.equal((tab.match(/sticky top-16/g) || []).length, 1);
  assert.match(tab, /v-if="compactBar" class="sticky/);
  assert.match(tab, /v-else ref="cardsWrapEl" class="grid/);
  assert.match(tab, /scrollIntoView/);
});

test('backlog bulk: um pedido transacional, falha não aplica nada', () => {
  const db = initDatabase();
  const acc = db.prepare('SELECT id FROM accounts LIMIT 1').get().id;
  const cat = (name) => db.prepare('SELECT id FROM categories WHERE name = ?').get(name).id;
  const insert = db.prepare(`INSERT INTO transactions
    (account_id, category_id, date, amount, description, type, is_locked)
    VALUES (?, NULL, '2026-03-01', -1000, ?, 'EXPENSE', 0)`);
  insert.run(acc, 'COMPRA ALFA MERCADO');
  insert.run(acc, 'COMPRA BETA MERCADO');
  assert.throws(() => engine.groupsBulk({ items: [
    { entity_key: 'ALFA MERCADO', category_id: cat('Supermercado'), expected_count: 1 },
    { entity_key: 'BETA MERCADO', category_id: 999999, expected_count: 1 }
  ] }), /Lote não aplicado/);
  assert.equal(db.prepare(
    "SELECT COUNT(*) AS n FROM transactions WHERE description LIKE 'COMPRA %MERCADO' AND category_id IS NULL").get().n, 2);
  const ok = engine.groupsBulk({ items: [
    { entity_key: 'ALFA MERCADO', category_id: cat('Supermercado'), expected_count: 1, create_rule: true },
    { entity_key: 'BETA MERCADO', category_id: cat('Supermercado'), expected_count: 1 }
  ] });
  assert.equal(ok.applied_groups, 2);
  assert.equal(ok.applied_movements, 2);
});

test('cartões Organizar clicáveis sem botão interno repetido', () => {
  const tab = fs.readFileSync(new URL(
    '../../frontend/src/components/maintenance/CleanupAutomationTab.vue', import.meta.url), 'utf8');
  assert.ok(!tab.includes('Abrir Categorização por Grupos'));
  assert.ok(!tab.includes('Abrir Detetor de Perfis'));
  assert.equal((tab.match(/hover:border-accent-line/g) || []).length, 4);
});
