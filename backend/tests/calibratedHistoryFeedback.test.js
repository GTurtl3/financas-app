// Regressões BD real (5511 mov, 4299 sem categoria, 0 regras):
// motor aplicava zero/sem feedback e gráficos ilegíveis em dark.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-motor-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const engine = await import('../src/services/calibratedAutomationService.js');
const { classifyKind } = await import('../src/services/correspondenceGraphService.js');

test('histórico consistente 3/3 + ATM aplicam (antes: zero)', () => {
  const db = initDatabase();
  const acc = Number(db.prepare(
    "INSERT INTO accounts (name, type, initial_balance) VALUES ('Conta', 'BANK', 0)").run().lastInsertRowid);
  const cat = (name) => db.prepare('SELECT id FROM categories WHERE name = ?').get(name).id;
  const insert = db.prepare(`INSERT INTO transactions
    (account_id, category_id, date, amount, description, type, is_locked)
    VALUES (?, ?, ?, ?, ?, 'EXPENSE', 0)`);
  db.transaction(() => {
    for (let i = 0; i < 3; i += 1) insert.run(acc, cat('Supermercado'), '2026-01-01', -2000, 'COMPRA LOJA CONSISTENTE');
    for (let i = 0; i < 10; i += 1) insert.run(acc, null, '2026-02-01', -1000, 'COMPRA LOJA CONSISTENTE');
    for (let i = 0; i < 5; i += 1) insert.run(acc, null, '2026-02-02', -5000, 'LEVANTAMENTO NUMERARIO');
  })();
  const result = engine.runCalibratedAutomation({});
  assert.equal(result.status, 'APPLIED');
  assert.equal(result.applied, 15);
  assert.ok(result.run_id);
  assert.equal(db.prepare(
    'SELECT COUNT(*) AS n FROM transactions WHERE category_id IS NULL').get().n, 0);
});

test('variantes de imposto do selo são taxas bancárias', () => {
  for (const desc of ['IMPOSTO DO SELO', 'IMP SELO', 'IMPOSTO SELO', 'IMPOSTO DE SELO']) {
    assert.equal(classifyKind({ description: desc, amount: -100, type: 'EXPENSE' }).kind,
      'BANK_FEE_INTEREST', desc);
  }
});

test('feedback persistente do motor + tema de gráficos legível', () => {
  const read = (rel) => fs.readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
  const panel = read('frontend/src/components/maintenance/ExceptionsPanel.vue');
  assert.match(panel, /lastResult/);
  assert.match(panel, /Motor calibrado: \{0\} aplicados de \{1\} elegíveis/);
  assert.match(panel, /Nada foi alterado/);
  const theme = read('frontend/src/utils/chartTheme.js');
  assert.match(theme, /--rgb-\$\{name\}/);
  assert.ok(!theme.includes('--color-${name}'));
  assert.match(theme, /tokenColor\('ink-2'\)/);
});
