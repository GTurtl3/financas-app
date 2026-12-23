// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const { DUPLICATE_THRESHOLDS, selectDuplicatesByThreshold, countDuplicatesByThreshold } =
  await import('../../frontend/src/utils/duplicateSelection.js');

const pairs = [
  { transaction_ids: [1, 2], confidence: 0.8 },
  { transaction_ids: [3, 4], confidence: 0.85 },
  { transaction_ids: [5, 6], confidence: 0.9 },
  { transaction_ids: [7, 8], confidence: 0.98 }
];

// Main Logic
test('duplicados: selecionar por limiar 80/85/95, todas e nenhuma', () => {
  assert.deepEqual(DUPLICATE_THRESHOLDS, [0.8, 0.85, 0.95]);
  assert.deepEqual([...selectDuplicatesByThreshold(pairs, 0.8)], ['1:2', '3:4', '5:6', '7:8']);
  assert.deepEqual([...selectDuplicatesByThreshold(pairs, 0.85)], ['3:4', '5:6', '7:8']);
  assert.deepEqual([...selectDuplicatesByThreshold(pairs, 0.95)], ['7:8']);
  assert.equal(selectDuplicatesByThreshold(pairs, null).size, 4);
  assert.equal(countDuplicatesByThreshold(pairs, 0.85), 3);
});

test('duplicados: UI tem botões de limiar e lote sem filtro escondido de 95%', () => {
  const ui = read('frontend/src/components/maintenance/OrganizationSuggestions.vue');
  assert.match(ui, /DUPLICATE_THRESHOLDS/);
  assert.match(ui, /selectDupsByThreshold\(threshold\)/);
  assert.match(ui, /selectAllDups/);
  assert.match(ui, /selectNoDups/);
  // Checkbox de lote para todos os pares, não só alta confiança.
  assert.doesNotMatch(ui, /v-if="highConfidence\(d\)"/);
  // Apagar usa exatamente os selecionados (contagem do botão = apagados).
  assert.doesNotMatch(ui, /selectedDups\.value\.has\(dupKey\(d\)\) && highConfidence\(d\)/);
  // Aviso extra quando o lote inclui confiança abaixo de 95%.
  assert.match(ui, /abaixo de 95%/);
});

test('duplicados: manter os dois em lote, com undo do lote', () => {
  const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-keepboth-'));
  const code = `
    import { initDatabase } from './src/db/database.js';
    import * as org from './src/services/organizationService.js';
    const db = initDatabase();
    const account = db.prepare("INSERT INTO accounts (name, type) VALUES ('Conta Sintética', 'BANK')").run().lastInsertRowid;
    const insert = db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, ?, ?, ?, 'EXPENSE')");
    const a1 = Number(insert.run(account, '2026-01-10', -3000, 'COMPRA LOJA EXEMPLO').lastInsertRowid);
    const a2 = Number(insert.run(account, '2026-01-10', -3000, 'COMPRA LOJA EXEMPLO').lastInsertRowid);
    const b1 = Number(insert.run(account, '2026-02-10', -1500, 'COMPRA CAFE EXEMPLO').lastInsertRowid);
    const b2 = Number(insert.run(account, '2026-02-11', -1500, 'COMPRA CAFE EXEMPLO').lastInsertRowid);
    const before = org.getOrganizationSuggestions().duplicates.length;
    const result = org.dismissDuplicate({ pairs: [[a1, a2], [b1, b2]] });
    const after = org.getOrganizationSuggestions().duplicates.length;
    org.undoDuplicateAction(result.batch_id);
    const afterUndo = org.getOrganizationSuggestions().duplicates.length;
    console.log(JSON.stringify({ before, result, after, afterUndo }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir, env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') }, encoding: 'utf-8'
  });
  const result = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(result.before, 2);
  assert.equal(result.result.dismissed, 2);
  assert.equal(result.after, 0);
  assert.equal(result.afterUndo, 2);
  const ui = read('frontend/src/components/maintenance/OrganizationSuggestions.vue');
  assert.match(ui, /Manter os dois selecionados/);
  assert.match(ui, /keepBothSelected/);
});
