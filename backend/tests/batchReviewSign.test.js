// Regressão #178: preview >=70% incluía categoria incompatível com o
// sinal (ML sem filtro), canais PayPal como Transferências entre Pessoas
// e grupos de sinais mistos; confirmar falhava a meio.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-batch-sign-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const engine = await import('../src/services/calibratedAutomationService.js');

test('lote >=70%: sinal filtrado, canal fora, sinais mistos separados, atómico', () => {
  const db = initDatabase();
  const acc = Number(db.prepare(
    "INSERT INTO accounts (name, type, initial_balance) VALUES ('Conta', 'BANK', 0)").run().lastInsertRowid);
  const cat = (name) => db.prepare('SELECT id FROM categories WHERE name = ?').get(name).id;
  const insert = db.prepare(`INSERT INTO transactions
    (account_id, category_id, date, amount, description, type, is_locked)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);
  db.transaction(() => {
    // Treino ML bloqueado: LOJA SINAL = despesa; outra classe p/ contraste.
    for (let i = 0; i < 6; i += 1) insert.run(acc, cat('Supermercado'), '2026-01-01', -2000, 'COMPRA LOJA SINAL', 'EXPENSE', 1);
    for (let i = 0; i < 6; i += 1) insert.run(acc, cat('Transferências entre Pessoas'), '2026-01-01', -2000, 'TRF PESSOA TREINO', 'EXPENSE', 1);
    // Reembolso positivo da mesma loja: ML sugere despesa -> fora do lote.
    insert.run(acc, null, '2026-02-01', 2000, 'COMPRA LOJA SINAL', 'INCOME', 0);
    // Despesa válida da mesma loja: entra.
    insert.run(acc, null, '2026-02-02', -2000, 'COMPRA LOJA SINAL', 'EXPENSE', 0);
    // Canal sem sub-comerciante: nunca Transferências entre Pessoas.
    insert.run(acc, null, '2026-02-03', -1500, 'COMPRA PAYPAL EUROPE', 'EXPENSE', 0);
    insert.run(acc, null, '2026-02-04', 1500, 'COMPRA PAYPAL PAYPAL', 'INCOME', 0);
    // Sinais mistos, categoria BOTH: grupos separados por sinal.
    for (let i = 0; i < 3; i += 1) insert.run(acc, cat('Transferências entre Pessoas'), '2026-01-02', -3000, 'TRF AMIGO MISTO', 'EXPENSE', 0);
    for (let i = 0; i < 3; i += 1) insert.run(acc, cat('Transferências entre Pessoas'), '2026-01-03', 3000, 'TRF AMIGO MISTO', 'INCOME', 0);
    insert.run(acc, null, '2026-02-05', -3000, 'TRF AMIGO MISTO', 'EXPENSE', 0);
    insert.run(acc, null, '2026-02-06', 3000, 'TRF AMIGO MISTO', 'INCOME', 0);
  })();
  const preview = engine.batchReview({});
  const keys = preview.groups.map((g) => g.key);
  assert.ok(!keys.some((k) => k.includes('PAYPAL')), `canal fora: ${keys}`);
  const loja = preview.groups.filter((g) => g.group_key.includes('LOJA SINAL'));
  assert.equal(loja.reduce((n, g) => n + g.count, 0), 1, 'só a despesa, não o reembolso');
  const misto = preview.groups.filter((g) => g.group_key.includes('AMIGO MISTO'));
  assert.equal(misto.length, 2, `sinais separados: ${JSON.stringify(misto)}`);
  assert.deepEqual(misto.map((g) => g.sign).sort(), ['NEG', 'POS']);
  const before = db.prepare(
    'SELECT COUNT(*) AS n FROM transactions WHERE category_id IS NULL').get().n;
  const applied = engine.batchReview({ confirm: true });
  assert.equal(applied.applied, preview.total_movements, 'confirma tudo do preview');
  assert.equal(applied.remaining_uncategorized, before - preview.total_movements);
  engine.undoRun(applied.run_id);
  assert.equal(db.prepare(
    'SELECT COUNT(*) AS n FROM transactions WHERE category_id IS NULL').get().n, before,
    'undo repõe o lote inteiro');
});

test('guardrails: ISLA educação, supermercado alimentação, LDA/self nunca Pessoas', () => {
  const db = initDatabase();
  const acc = db.prepare('SELECT id FROM accounts LIMIT 1').get().id;
  const insert = db.prepare(`INSERT INTO transactions
    (account_id, category_id, date, amount, description, type, is_locked)
    VALUES (?, NULL, '2026-03-01', ?, ?, ?, 0)`);
  insert.run(acc, -25000, 'PAG ISLA GAIA PROPINAS', 'EXPENSE');
  insert.run(acc, -4000, 'COMPRA SUPERMERCADO CENTRAL', 'EXPENSE');
  insert.run(acc, -4000, 'COMPRA PANIFICADORA CENTRAL', 'EXPENSE');
  insert.run(acc, -9000, 'TRF EMPRESA EXEMPLO LDA', 'EXPENSE');
  insert.run(acc, -9000, 'TRF DAVID', 'EXPENSE');
  const preview = engine.batchReview({});
  const byKey = (frag) => preview.groups.find((g) => g.group_key.includes(frag));
  assert.equal(byKey('ISLA')?.category_name, 'Educação e Formação', JSON.stringify(preview.groups));
  assert.equal(byKey('SUPERMERCADO')?.category_name, 'Alimentação e Supermercado');
  assert.equal(byKey('PANIFICADORA')?.category_name, 'Alimentação e Supermercado');
  assert.ok(!preview.groups.some((g) => g.group_key.includes('LDA')
    && g.category_name === 'Transferências entre Pessoas'));
  assert.ok(!preview.groups.some((g) => g.group_key === 'DAVID'));
  for (const name of ['Educação e Formação', 'Saúde', 'Alimentação e Supermercado',
    'Trabalho e Negócio', 'Viagens', 'Animais']) {
    assert.ok(db.prepare('SELECT id FROM categories WHERE name = ?').get(name), name);
  }
});
