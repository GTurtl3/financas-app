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
    const conflictCat = db.prepare("SELECT id FROM categories WHERE name = 'Compras e Vestuário'").get().id;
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
  assert.equal(result.cash.category_name, 'Levantamentos e Dinheiro');
  assert.ok(result.cash.reasons.includes('CASH_WITHDRAWAL'));
  assert.equal(result.trf.person_name, 'Maria Exemplo');
  assert.ok(result.trf.reasons.includes('TRANSFER_TEXT'));
});

test('regras aprendidas: sem explosão de contrapartes únicas; limpeza de sem uso com undo', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import * as cleanup from './src/services/cleanupService.js';
    import { applyOrganizationSuggestions } from './src/services/organizationService.js';
    const db = initDatabase();
    const account = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('Banco', 'BANK')").run().lastInsertRowid);
    const cat = db.prepare("SELECT id FROM categories WHERE name = 'Supermercado'").get().id;
    const insert = db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, ?, ?, ?, 'EXPENSE')");
    const items = [];
    // 30 contrapartes únicas (TRF) + 1 comerciante repetido 4x + genérico.
    for (let i = 0; i < 30; i += 1) {
      const id = Number(insert.run(account, '2026-01-10', -1000 - i, 'TRF PESSOA UNICA ' + i).lastInsertRowid);
      items.push({ transaction_id: id, keyword: 'PESSOA UNICA ' + i, category_id: cat, tag_ids: [] });
    }
    for (let i = 0; i < 4; i += 1) {
      const id = Number(insert.run(account, '2026-02-0' + (i + 1), -2000, 'COMPRA LOJA REPETIDA').lastInsertRowid);
      items.push({ transaction_id: id, keyword: 'LOJA REPETIDA', category_id: cat, tag_ids: [] });
    }
    const genericId = Number(insert.run(account, '2026-03-01', -500, 'TRF ALGUEM').lastInsertRowid);
    items.push({ transaction_id: genericId, keyword: 'TRANSFERENCIA', category_id: cat, tag_ids: [] });
    const applied = applyOrganizationSuggestions({ items, learn: true });
    const rulesAfterLearn = db.prepare('SELECT keyword FROM categorization_rules').all().map((r) => r.keyword);
    // Regras sem uso: keyword que não corresponde a nenhum movimento.
    db.prepare("INSERT INTO categorization_rules (keyword, category_id) VALUES ('COMERCIANTE FANTASMA', ?)").run(cat);
    db.prepare("INSERT INTO categorization_rules (keyword, category_id) VALUES ('OUTRO FANTASMA', ?)").run(cat);
    const report = cleanup.getCleanupReport();
    let noConfirmError = null;
    try { cleanup.cleanupRules({ unused: true }); } catch (e) { noConfirmError = e.status; }
    const cleaned = cleanup.cleanupRules({ unused: true, confirm: true, expected_count: report.unused_rules.count });
    const rulesAfterClean = db.prepare('SELECT COUNT(*) AS n FROM categorization_rules').get().n;
    cleanup.undoCleanupAction(cleaned.batch_id);
    const rulesUndone = db.prepare('SELECT COUNT(*) AS n FROM categorization_rules').get().n;
    console.log(JSON.stringify({ applied, rulesAfterLearn, unused: report.unused_rules, noConfirmError, cleaned, rulesAfterClean, rulesUndone }));
  `);
  assert.deepEqual(result.rulesAfterLearn, ['LOJA REPETIDA']);
  assert.equal(result.applied.learned_rules, 1);
  assert.ok(result.applied.learned_skipped >= 30);
  assert.equal(result.unused.count, 2);
  assert.equal(result.noConfirmError, 400);
  assert.equal(result.cleaned.deleted, 2);
  assert.equal(result.rulesAfterClean, 1);
  assert.equal(result.rulesUndone, 3);
});

test('nomes parecidos: fuzzy/subset/acrónimo, confirmação, alias e fusões com conflito', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import * as cleanup from './src/services/cleanupService.js';
    import { nameSimilarity } from './src/utils/nameMatch.js';
    import { getOrganizationSuggestions, applyOrganizationSuggestions, undoOrganizationBatch } from './src/services/organizationService.js';
    const db = initDatabase();
    const sims = {
      accents: nameSimilarity('José Águas', 'JOSE AGUAS'),
      subset: nameSimilarity('Maria Silva', 'Maria Silva Santos'),
      acronym: nameSimilarity('TMP', 'Transportes Metropolitanos do Porto'),
      fuzzy: nameSimilarity('Continente Modelo', 'Continente Modeloo'),
      different: nameSimilarity('Maria Silva', 'Joao Pereira')
    };
    const account = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('Banco', 'BANK')").run().lastInsertRowid);
    const person = Number(db.prepare("INSERT INTO people (name, type) VALUES ('Transportes Metropolitanos do Porto', 'ENTITY')").run().lastInsertRowid);
    const maria = Number(db.prepare("INSERT INTO people (name, type) VALUES ('Maria Silva Santos', 'PERSON')").run().lastInsertRowid);
    const insert = db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, ?, ?, ?, 'EXPENSE')");
    insert.run(account, '2026-05-06', -140, 'COMPRA TMP');
    const mariaTx = Number(insert.run(account, '2026-05-07', -5000, 'TRF MARIA SILVA').lastInsertRowid);
    const suggestions = getOrganizationSuggestions().suggestions;
    const mariaSuggestion = suggestions.find((s) => s.transaction_id === mariaTx);
    const applied = applyOrganizationSuggestions({ items: [mariaSuggestion], learn: false });
    const aliasAfter = db.prepare('SELECT match_keywords FROM people WHERE id = ?').get(maria).match_keywords;
    undoOrganizationBatch(applied.batch_id);
    const aliasUndone = db.prepare('SELECT match_keywords FROM people WHERE id = ?').get(maria).match_keywords;
    // Duplicados fuzzy em todas as entidades + conflitos bloqueados.
    const catA = Number(db.prepare("INSERT INTO categories (name, type) VALUES ('Alimentação', 'EXPENSE')").run().lastInsertRowid);
    const catB = Number(db.prepare("INSERT INTO categories (name, type) VALUES ('Alimentacao Casa', 'EXPENSE')").run().lastInsertRowid);
    const catConflict = Number(db.prepare("INSERT INTO categories (name, type) VALUES ('Renda', 'INCOME')").run().lastInsertRowid);
    const catConflict2 = Number(db.prepare("INSERT INTO categories (name, type) VALUES ('Renda Casa', 'EXPENSE')").run().lastInsertRowid);
    insert.run(account, '2026-06-01', -1000, 'COMPRA MERCADO');
    db.prepare('UPDATE transactions SET category_id = ? WHERE description = ?').run(catB, 'COMPRA MERCADO');
    const tagA = db.prepare("SELECT id FROM tags WHERE name = 'Trabalho'").get().id;
    const tagB = Number(db.prepare("INSERT INTO tags (name) VALUES ('Trabalho Extra')").run().lastInsertRowid);
    const txId = db.prepare('SELECT id FROM transactions WHERE description = ?').get('COMPRA MERCADO').id;
    db.prepare('INSERT INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?), (?, ?)').run(txId, tagA, txId, tagB);
    const report = cleanup.getCleanupReport();
    let conflictError = null;
    try { cleanup.mergeCategories({ source_id: catConflict2, target_id: catConflict }); } catch (e) { conflictError = e.status; }
    const mergedCat = cleanup.mergeCategories({ source_id: catB, target_id: catA });
    const catAfter = db.prepare('SELECT category_id FROM transactions WHERE id = ?').get(txId).category_id;
    cleanup.undoCleanupAction(mergedCat.batch_id);
    const catUndone = db.prepare('SELECT category_id FROM transactions WHERE id = ?').get(txId).category_id;
    const mergedTag = cleanup.mergeTags({ source_id: tagB, target_id: tagA });
    const tagsAfter = db.prepare('SELECT tag_id FROM transaction_tags WHERE transaction_id = ? ORDER BY tag_id').all(txId).map((r) => r.tag_id);
    cleanup.undoCleanupAction(mergedTag.batch_id);
    const tagsUndone = db.prepare('SELECT tag_id FROM transaction_tags WHERE transaction_id = ? ORDER BY tag_id').all(txId).map((r) => r.tag_id);
    console.log(JSON.stringify({ sims, suggestions, mariaSuggestion, applied, aliasAfter, aliasUndone,
      dupCats: report.duplicate_categories, dupTags: report.duplicate_tags, conflictError,
      catAfter, catA, catB, catUndone, tagsAfter, tagsUndone, tagA, tagB }));
  `);
  assert.equal(result.sims.accents.score, 1);
  assert.equal(result.sims.subset.kind, 'SUBSET');
  assert.equal(result.sims.acronym.kind, 'ACRONYM');
  assert.ok(result.sims.fuzzy.score >= 0.85);
  assert.ok(result.sims.different.score < 0.78);
  // Nome parcial (subset) fica abaixo de 0,80: nunca no aplicar-todas.
  assert.ok(result.mariaSuggestion);
  assert.ok(result.mariaSuggestion.confidence < 0.8);
  assert.ok(result.mariaSuggestion.reasons.includes('NAME_PARTIAL'));
  assert.equal(result.applied.learned_aliases, 1);
  assert.match(result.aliasAfter, /MARIA SILVA/);
  assert.equal(result.aliasUndone, null);
  assert.ok(result.dupCats.some((g) => !g.conflict && g.similarity >= 0.85));
  assert.ok(result.dupCats.some((g) => g.conflict));
  assert.ok(result.dupTags.length >= 1);
  assert.equal(result.conflictError, 400);
  assert.equal(result.catAfter, result.catA);
  assert.equal(result.catUndone, result.catB);
  assert.deepEqual(result.tagsAfter, [result.tagA]);
  assert.deepEqual(result.tagsUndone, [result.tagA, result.tagB].sort((a, b) => a - b));
});
