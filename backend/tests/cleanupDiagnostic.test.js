// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { merchantKey, descriptionKind } from '../src/utils/merchant.js';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runScenario(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-cleanup-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') },
    encoding: 'utf-8'
  });
  return JSON.parse(out.trim().split('\n').at(-1));
}

test('normalização: TRF/COMPRA/LEVANTAMENTO agrupam pelo comerciante', () => {
  assert.equal(merchantKey('TRF. IMED. PARA MARIA EXEMPLO 123456'), 'MARIA EXEMPLO');
  assert.equal(merchantKey('TRF MB WAY PARA JOAO EXEMPLO'), 'JOAO EXEMPLO');
  assert.equal(merchantKey('COMPRA *1234 CONTINENTE PORTO'), 'CONTINENTE');
  assert.equal(merchantKey('COMPRA CONTINENTE LISBOA'), 'CONTINENTE');
  assert.equal(merchantKey('LEVANTAMENTO PORTO 9876'), 'LEVANTAMENTO');
  assert.equal(merchantKey('LEVANTAMENTO GAIA'), 'LEVANTAMENTO');
  assert.equal(descriptionKind('LEVANTAMENTO PORTO'), 'CASH_WITHDRAWAL');
  assert.equal(descriptionKind('TRF PARA MARIA'), 'TRANSFER_TEXT');
  assert.equal(descriptionKind('COMPRA LOJA'), 'PURCHASE');
});

test('limpeza: fundir contas/pessoas, regras e duplicados exatos com undo', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import * as cleanup from './src/services/cleanupService.js';
    import { getUncategorizedGroups } from './src/services/transactionService.js';
    const db = initDatabase();
    const main = Number(db.prepare("INSERT INTO accounts (name, type, parser_type) VALUES ('Banco Principal', 'BANK', 'SANTANDER')").run().lastInsertRowid);
    const dup = Number(db.prepare("INSERT INTO accounts (name, type, parser_type) VALUES ('Banco ...9020', 'BANK', 'SANTANDER')").run().lastInsertRowid);
    const insert = db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, ?, ?, ?, 'EXPENSE')");
    for (let i = 0; i < 5; i += 1) {
      insert.run(main, '2018-01-0' + (i + 1), -1000 - i, 'COMPRA LOJA EXEMPLO');
      insert.run(dup, '2018-01-0' + (i + 1), -1000 - i, 'COMPRA LOJA EXEMPLO');
    }
    insert.run(main, '2018-02-01', -500, 'LEVANTAMENTO PORTO');
    insert.run(main, '2018-02-02', -500, 'LEVANTAMENTO GAIA');
    const report = cleanup.getCleanupReport();
    const merged = cleanup.mergeAccounts({ source_id: dup, target_id: main, expected_source_transactions: 5 });
    const afterMerge = {
      accounts: db.prepare('SELECT COUNT(*) AS n FROM accounts WHERE id = ?').get(dup).n,
      mainTx: db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE account_id = ?').get(main).n
    };
    const exact = cleanup.resolveExactDuplicates({ confirm: true, expected_removable: 5 });
    const afterExact = db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n;
    cleanup.undoCleanupAction(merged.batch_id);
    const afterUndoMerge = {
      dupTx: db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE account_id = ?').get(dup).n,
      total: db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n
    };
    const p1 = Number(db.prepare("INSERT INTO people (name, type) VALUES ('Loja Exemplo', 'ENTITY')").run().lastInsertRowid);
    const p2 = Number(db.prepare("INSERT INTO people (name, type) VALUES ('LOJA EXEMPLO', 'ENTITY')").run().lastInsertRowid);
    db.prepare('UPDATE transactions SET person_id = ? WHERE account_id = ?').run(p2, dup);
    const peopleReport = cleanup.getCleanupReport().duplicate_people;
    const mergedPeople = cleanup.mergePeople({ source_id: p2, target_id: p1 });
    const peopleAfter = db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE person_id = ?').get(p1).n;
    cleanup.undoCleanupAction(mergedPeople.batch_id);
    const peopleUndone = db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE person_id = ?').get(p2).n;
    const cat = db.prepare("SELECT id FROM categories WHERE name = 'Supermercado'").get().id;
    const rule = db.prepare("INSERT INTO categorization_rules (keyword, category_id) VALUES ('LOJA EXEMPLO', ?)");
    rule.run(cat); rule.run(cat);
    const conflictCat = db.prepare("SELECT id FROM categories WHERE name = 'Compras'").get().id;
    db.prepare("INSERT INTO categorization_rules (keyword, category_id) VALUES ('CAFE EXEMPLO', ?)").run(cat);
    db.prepare("INSERT INTO categorization_rules (keyword, category_id) VALUES ('CAFE EXEMPLO', ?)").run(conflictCat);
    const rulesReport = cleanup.getCleanupReport().duplicate_rules;
    let conflictError = null;
    try {
      cleanup.cleanupRules({ items: rulesReport.map((g) => ({ keep_id: g.keep_id })) });
    } catch (e) { conflictError = e.status; }
    const cleaned = cleanup.cleanupRules({ items: rulesReport.filter((g) => !g.conflict).map((g) => ({ keep_id: g.keep_id })) });
    const rulesAfter = db.prepare('SELECT COUNT(*) AS n FROM categorization_rules').get().n;
    cleanup.undoCleanupAction(cleaned.batch_id);
    const rulesUndone = db.prepare('SELECT COUNT(*) AS n FROM categorization_rules').get().n;
    const groups = getUncategorizedGroups().groups.map((g) => g.entityKey);
    console.log(JSON.stringify({ report, merged, afterMerge, exact, afterExact, afterUndoMerge,
      peopleReport, peopleAfter, peopleUndone, rulesReport, conflictError, cleaned, rulesAfter, rulesUndone, groups }));
  `);
  assert.equal(result.report.account_overlaps.length, 1);
  assert.equal(result.report.account_overlaps[0].overlap_percent, 100);
  assert.deepEqual(result.afterMerge, { accounts: 0, mainTx: 12 });
  assert.equal(result.exact.deleted, 5);
  assert.equal(result.afterExact, 7);
  assert.equal(result.afterUndoMerge.dupTx, 0); // duplicados apagados não voltam com undo da fusão
  assert.equal(result.peopleReport.length, 1);
  assert.equal(result.peopleAfter, 0); // movimentos da conta dup foram apagados como duplicados exatos
  assert.equal(result.rulesReport.length, 2);
  assert.ok(result.rulesReport.some((g) => g.conflict));
  assert.equal(result.conflictError, 400);
  assert.equal(result.cleaned.deleted, 1);
  assert.equal(result.rulesAfter, 3);
  assert.equal(result.rulesUndone, 4);
  assert.ok(result.groups.includes('LEVANTAMENTO'));
});

test('sugestões: levantamento e transferência com perfil', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import { getOrganizationSuggestions } from './src/services/organizationService.js';
    const db = initDatabase();
    const account = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('Banco Exemplo', 'BANK')").run().lastInsertRowid);
    db.prepare("INSERT INTO categories (name, type) VALUES ('Levantamento', 'EXPENSE')").run();
    db.prepare("INSERT INTO people (name, type, match_keywords) VALUES ('Maria Exemplo', 'PERSON', 'MARIA EXEMPLO')").run();
    const insert = db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, ?, ?, ?, 'EXPENSE')");
    const cash = Number(insert.run(account, '2026-01-01', -5000, 'LEVANTAMENTO PORTO 1234').lastInsertRowid);
    const trf = Number(insert.run(account, '2026-01-02', -2000, 'TRF. IMED. PARA MARIA EXEMPLO').lastInsertRowid);
    const suggestions = getOrganizationSuggestions().suggestions;
    console.log(JSON.stringify({
      cash: suggestions.find((s) => s.transaction_id === cash),
      trf: suggestions.find((s) => s.transaction_id === trf)
    }));
  `);
  assert.equal(result.cash.category_name, 'Levantamento');
  assert.ok(result.cash.reasons.includes('CASH_WITHDRAWAL'));
  assert.equal(result.trf.person_name, 'Maria Exemplo');
  assert.ok(result.trf.reasons.includes('TRANSFER_TEXT'));
});
