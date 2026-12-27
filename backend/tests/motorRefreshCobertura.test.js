// Regressões pós-motor BD real: banner com contagem stale (813 vs 812),
// cobertura segura (histórico forte, salário, taxas) e TRF nunca auto.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-motor2-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const engine = await import('../src/services/calibratedAutomationService.js');

test('cobertura segura + contagens restantes consistentes', () => {
  const db = initDatabase();
  const acc = Number(db.prepare(
    "INSERT INTO accounts (name, type, initial_balance) VALUES ('Conta', 'BANK', 0)").run().lastInsertRowid);
  const cat = (name) => db.prepare('SELECT id FROM categories WHERE name = ?').get(name).id;
  const insert = db.prepare(`INSERT INTO transactions
    (account_id, category_id, date, amount, description, type, is_locked)
    VALUES (?, ?, ?, ?, ?, ?, 0)`);
  db.transaction(() => {
    // Histórico forte 5/5: compra de 150 EUR deve auto-aplicar (limiar 95).
    for (let i = 0; i < 5; i += 1) insert.run(acc, cat('Supermercado'), '2026-01-01', -15000, 'COMPRA LOJA FORTE', 'EXPENSE');
    insert.run(acc, null, '2026-02-01', -15000, 'COMPRA LOJA FORTE', 'EXPENSE');
    // Salário explícito e taxa de manutenção: determinísticos.
    insert.run(acc, null, '2026-02-01', 150000, 'VENCIMENTO EMPRESA X', 'INCOME');
    insert.run(acc, null, '2026-02-01', -600, 'MANUTENCAO DE CONTA', 'EXPENSE');
    // TRF com histórico forte: nunca auto como despesa sem regra explícita.
    for (let i = 0; i < 5; i += 1) insert.run(acc, cat('Outros / Por Rever'), '2026-01-01', -5000, 'TRF P JOAO SILVA', 'EXPENSE');
    insert.run(acc, null, '2026-02-01', -5000, 'TRF P JOAO SILVA', 'EXPENSE');
    // Sem sugestão nenhuma: contado à parte, não "abaixo do limiar".
    insert.run(acc, null, '2026-02-01', -1234, 'XYZQ DESCONHECIDO', 'EXPENSE');
  })();
  const result = engine.runCalibratedAutomation({});
  assert.equal(result.status, 'APPLIED');
  assert.equal(result.applied, 3, JSON.stringify(result));
  const uncat = db.prepare(
    'SELECT COUNT(*) AS n FROM transactions WHERE category_id IS NULL').get().n;
  assert.equal(uncat, 2);
  assert.equal(result.remaining_uncategorized, uncat);
  assert.equal(result.exceptions.no_suggestion, 1);
  const salary = db.prepare(
    "SELECT category_id FROM transactions WHERE description LIKE 'VENCIMENTO%'").get();
  assert.equal(salary.category_id, cat('Salário e Trabalho'));
});

test('painel refresca antes do banner de sucesso e limpa resultado no undo', () => {
  const panel = fs.readFileSync(new URL(
    '../../frontend/src/components/maintenance/ExceptionsPanel.vue', import.meta.url), 'utf8');
  const run = panel.slice(panel.indexOf('async function runCalibrated'),
    panel.indexOf('async function undoLastRun'));
  assert.ok(run.indexOf('await load()') < run.indexOf("emit('success'"),
    'banner deve usar totalGroups já refrescado');
  const undo = panel.slice(panel.indexOf('async function undoLastRun'),
    panel.indexOf('async function decideGroup'));
  assert.match(undo, /lastResult\.value = null/);
  assert.ok(undo.indexOf('await load()') < undo.indexOf("emit('success'"));
});
