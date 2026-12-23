// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

function runScenario(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-trf-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') },
    encoding: 'utf-8'
  });
  return JSON.parse(out.trim().split('\n').at(-1));
}

// Main Logic
test('transferências internas: preview com confiança, ligar selecionados em lote, TRF bruto fora dos totais', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import * as tx from './src/services/transactionService.js';
    import * as stats from './src/services/statsService.js';
    const db = initDatabase();
    const a = db.prepare("INSERT INTO accounts (name, type) VALUES ('Conta A', 'BANK')").run().lastInsertRowid;
    const b = db.prepare("INSERT INTO accounts (name, type) VALUES ('Conta B', 'BANK')").run().lastInsertRowid;
    const insert = db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, ?, ?, ?, ?)");
    // Par TRF simples (sem IMED/banco no texto): tem de ser detetado.
    const out1 = Number(insert.run(a, '2026-01-10', -50000, 'TRF EXEMPLO', 'EXPENSE').lastInsertRowid);
    const in1 = Number(insert.run(b, '2026-01-10', 50000, 'TRF EXEMPLO', 'INCOME').lastInsertRowid);
    const out2 = Number(insert.run(a, '2026-02-10', -30000, 'TRF OUTRO', 'EXPENSE').lastInsertRowid);
    const in2 = Number(insert.run(b, '2026-02-12', 30000, 'TRF OUTRO', 'INCOME').lastInsertRowid);
    // TRF sem par e sem categoria: bruto não entra em entradas/despesas.
    insert.run(a, '2026-03-01', 200000, 'TRF SEM PAR', 'INCOME');
    // TRF categorizada pelo utilizador: continua a contar.
    const cat = db.prepare("INSERT INTO categories (name, type) VALUES ('Renda recebida', 'INCOME')").run().lastInsertRowid;
    db.prepare("INSERT INTO transactions (account_id, category_id, date, amount, description, type) VALUES (?, ?, '2026-03-02', 70000, 'TRF RENDA', 'INCOME')").run(a, cat);
    const preview = tx.previewInternalTransferPairs();
    const before = stats.getStatsOverview({}).totals;
    const linked = tx.autoLinkTransferPairs({ pairs: [[out1, in1]], expected_count: 1 });
    const afterOne = tx.previewInternalTransferPairs();
    let staleError = null;
    try { tx.autoLinkTransferPairs({ pairs: [[out2, in2]], expected_count: 5 }); } catch (e) { staleError = e.status; }
    const linkedRest = tx.autoLinkTransferPairs({ pairs: [[out2, in2]] });
    const after = stats.getStatsOverview({}).totals;
    tx.undoAutoLinkTransfers(linkedRest.batch_id);
    const afterUndo = tx.previewInternalTransferPairs();
    console.log(JSON.stringify({ preview, before, linked: linked.linkedPairsCount, afterOne: afterOne.pairs.length, staleError, after, afterUndo: afterUndo.pairs.length }));
  `);
  assert.equal(result.preview.pairs.length, 2);
  assert.ok(result.preview.pairs.every((pair) => pair.confidence >= 0.8 && pair.confidence <= 0.99));
  // Antes de ligar: pares prováveis + TRF sem par excluídos; só a renda categorizada conta.
  assert.equal(result.before.income, 70000);
  assert.equal(result.before.expense, 0);
  assert.equal(result.before.internal_transfers_excluded.trf_unpaired.count, 1);
  assert.equal(result.linked, 1);
  assert.equal(result.afterOne, 1);
  assert.equal(result.staleError, 409);
  assert.equal(result.after.income, 70000);
  assert.equal(result.afterUndo, 1);
});

test('UI: modal de transferências internas com lote por limiar', () => {
  const modal = read('frontend/src/components/transactions/InternalTransfersModal.vue');
  assert.match(modal, /UiBatchList/);
  assert.match(modal, /previewInternalTransfers/);
  assert.match(modal, /linkSelected/);
  const tab = read('frontend/src/components/maintenance/CleanupAutomationTab.vue');
  assert.match(tab, /InternalTransfersModal/);
});
