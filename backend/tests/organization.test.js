// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rootDir = path.resolve(backendDir, '..');

function runScenario(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-org-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') },
    encoding: 'utf-8'
  });
  return JSON.parse(out.trim().split('\n').at(-1));
}

test('sugestões com confiança, lote, aprender regra e desfazer', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import { getOrganizationSuggestions, applyOrganizationSuggestions, undoOrganizationBatch } from './src/services/organizationService.js';
    const db = initDatabase();
    const account = db.prepare("INSERT INTO accounts (name, type) VALUES ('Conta Sintética', 'BANK')").run().lastInsertRowid;
    db.prepare("INSERT OR IGNORE INTO categories (name, type) VALUES ('Supermercado', 'EXPENSE')").run();
    const category = db.prepare("SELECT id FROM categories WHERE name = 'Supermercado'").get().id;
    const person = db.prepare("INSERT INTO people (name, type, match_keywords) VALUES ('Loja Exemplo', 'ENTITY', 'LOJA EXEMPLO')").run().lastInsertRowid;
    const insert = db.prepare("INSERT INTO transactions (account_id, category_id, person_id, date, amount, description, type) VALUES (?, ?, ?, ?, ?, ?, 'EXPENSE')");
    insert.run(account, category, person, '2026-01-01', -1000, 'LOJA EXEMPLO LISBOA');
    insert.run(account, category, person, '2026-01-08', -1000, 'LOJA EXEMPLO LISBOA');
    insert.run(account, category, person, '2026-01-15', -1000, 'LOJA EXEMPLO LISBOA');
    const target = Number(insert.run(account, null, null, '2026-01-16', -1000, 'LOJA EXEMPLO LISBOA').lastInsertRowid);
    const before = getOrganizationSuggestions();
    const suggestion = before.suggestions.find((s) => s.transaction_id === target);
    const applied = applyOrganizationSuggestions({ items: [suggestion], learn: true });
    const after = db.prepare('SELECT category_id, person_id FROM transactions WHERE id = ?').get(target);
    const rules = db.prepare('SELECT COUNT(*) AS n FROM categorization_rules').get().n;
    undoOrganizationBatch(applied.batch_id);
    const undone = db.prepare('SELECT category_id, person_id FROM transactions WHERE id = ?').get(target);
    const rulesAfterUndo = db.prepare('SELECT COUNT(*) AS n FROM categorization_rules').get().n;
    console.log(JSON.stringify({ suggestion, duplicates: before.duplicates.length, recurring: before.recurring_candidates, applied, after, rules, undone, rulesAfterUndo, category: Number(category), person: Number(person) }));
  `);
  assert.equal(result.suggestion.category_id, result.category);
  assert.equal(result.suggestion.person_id, result.person);
  assert.ok(result.suggestion.confidence >= 0.8);
  // Compra semanal repetida é rotina, não duplicado (falsos Tmp).
  assert.equal(result.duplicates, 0);
  assert.ok(result.recurring.some((r) => r.periodicity === 'WEEKLY'));
  assert.deepEqual(result.after, { category_id: result.category, person_id: result.person });
  assert.equal(result.rules, 1);
  assert.deepEqual(result.undone, { category_id: null, person_id: null });
  assert.equal(result.rulesAfterUndo, 0);
});

test('auto-organizar só aplica regras explícitas', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import { autoOrganize } from './src/services/automationService.js';
    const db = initDatabase();
    const account = db.prepare("INSERT INTO accounts (name, type) VALUES ('Conta Sintética', 'BANK')").run().lastInsertRowid;
    db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, '2026-01-01', -500, 'CONTINENTE EXEMPLO', 'EXPENSE')").run(account);
    const summary = autoOrganize();
    const tx = db.prepare('SELECT category_id FROM transactions').get();
    console.log(JSON.stringify({ summary, tx }));
  `);
  assert.equal(result.summary.autoCategorized, 0);
  assert.equal(result.tx.category_id, null);
});

test('acessibilidade: linguagem visível, 44px, aria-live e reduced-motion', () => {
  const switcher = fs.readFileSync(path.join(rootDir, 'frontend/src/components/layout/LanguageSwitcher.vue'), 'utf-8');
  const app = fs.readFileSync(path.join(rootDir, 'frontend/src/App.vue'), 'utf-8');
  const layout = fs.readFileSync(path.join(rootDir, 'frontend/src/components/layout/AppLayout.vue'), 'utf-8');
  const style = fs.readFileSync(path.join(rootDir, 'frontend/src/style.css'), 'utf-8');
  assert.match(switcher, /aria-pressed/);
  assert.match(switcher, /min-h-11 min-w-11/);
  assert.match(app, /<LanguageSwitcher \/>/);
  assert.match(app, /aria-live="assertive"/);
  assert.match(layout, /aria-live="polite"/);
  assert.match(style, /min-height: 2\.75rem/);
  assert.match(style, /prefers-reduced-motion/);
  assert.match(style, /:focus-visible/);
});

test('acessibilidade: disabled legível, ajuda, atalhos e memória de escolhas', () => {
  const style = fs.readFileSync(path.join(rootDir, 'frontend/src/style.css'), 'utf-8');
  const bulk = fs.readFileSync(path.join(rootDir, 'frontend/src/components/transactions/TransactionBulkBar.vue'), 'utf-8');
  const layout = fs.readFileSync(path.join(rootDir, 'frontend/src/components/layout/AppLayout.vue'), 'utf-8');
  const help = fs.readFileSync(path.join(rootDir, 'frontend/src/components/layout/ShortcutHelp.vue'), 'utf-8');
  assert.match(style, /--color-disabled-ink/);
  assert.match(style, /button:disabled[\s\S]*opacity: 1 !important/);
  assert.doesNotMatch(bulk, /disabled:opacity/);
  assert.match(bulk, /Categorias frequentes/);
  assert.match(bulk, /aria-describedby/);
  assert.doesNotMatch(bulk, /<kbd>/);
  assert.match(bulk, /onShortcut/);
  const panel = fs.readFileSync(path.join(rootDir, 'frontend/src/components/layout/AccessibilityPanel.vue'), 'utf-8');
  assert.match(layout, /<AccessibilityPanel \/>/);
  assert.match(panel, /financas-accessibility/);
  assert.match(panel, /aria-expanded/);
  assert.match(style, /data-text-size/);
  assert.match(style, /data-contrast/);
  assert.match(layout, /onGlobalShortcut/);
  assert.match(help, /role="dialog"/);
  assert.match(help, /aria-modal="true"/);
});

test('mais de 200 sugestões: total e próximo lote sem repetir aplicadas', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import { getOrganizationSuggestions, applyOrganizationSuggestions } from './src/services/organizationService.js';
    const db = initDatabase();
    const account = db.prepare("INSERT INTO accounts (name, type) VALUES ('Conta Sintética', 'BANK')").run().lastInsertRowid;
    db.prepare("INSERT OR IGNORE INTO categories (name, type) VALUES ('Supermercado', 'EXPENSE')").run();
    const insert = db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, '2026-01-01', -1000, 'CONTINENTE EXEMPLO', 'EXPENSE')");
    for (let i = 0; i < 205; i += 1) insert.run(account);
    const before = getOrganizationSuggestions();
    const appliedIds = before.suggestions.map((s) => s.transaction_id);
    applyOrganizationSuggestions({ items: before.suggestions, learn: false });
    const after = getOrganizationSuggestions();
    console.log(JSON.stringify({ beforeTotal: before.total_suggestions, beforeShown: before.suggestions.length, afterTotal: after.total_suggestions, repeated: after.suggestions.filter((s) => appliedIds.includes(s.transaction_id)).length }));
  `);
  assert.equal(result.beforeTotal, 205);
  assert.equal(result.beforeShown, 200);
  assert.equal(result.afterTotal, 5);
  assert.equal(result.repeated, 0);
});

test('badge Organizar = quarentena + sem categoria; desce ao aplicar, sobe ao desfazer', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import { getOrganizationSuggestions, applyOrganizationSuggestions, undoOrganizationBatch } from './src/services/organizationService.js';
    import { getQuarantineCount } from './src/services/importService.js';
    const db = initDatabase();
    const account = db.prepare("INSERT INTO accounts (name, type) VALUES ('Conta Sintética', 'BANK')").run().lastInsertRowid;
    db.prepare("INSERT INTO import_quarantine (account_id, date, amount, description, external_hash, reason) VALUES (?, '2026-01-01', -100, 'DUP', 'h1', 'EXACT_HASH')").run(account);
    db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, '2026-01-01', -1000, 'CONTINENTE EXEMPLO', 'EXPENSE')").run(account);
    const before = getQuarantineCount();
    const applied = applyOrganizationSuggestions({ items: getOrganizationSuggestions().suggestions, learn: false });
    const afterApply = getQuarantineCount();
    undoOrganizationBatch(applied.batch_id);
    const afterUndo = getQuarantineCount();
    console.log(JSON.stringify({ before, afterApply, afterUndo }));
  `);
  assert.deepEqual(result.before, { pending: 1, uncategorized: 1, suggestions: null, organize_pending: 2 });
  assert.deepEqual(result.afterApply, { pending: 1, uncategorized: 0, suggestions: null, organize_pending: 1 });
  assert.deepEqual(result.afterUndo, { pending: 1, uncategorized: 1, suggestions: null, organize_pending: 2 });
  const api = fs.readFileSync(path.join(rootDir, 'frontend/src/services/apiClient.js'), 'utf-8');
  const layout = fs.readFileSync(path.join(rootDir, 'frontend/src/components/layout/AppLayout.vue'), 'utf-8');
  assert.match(api, /organize-updated/);
  assert.match(layout, /organize_pending/);
  assert.match(layout, /addEventListener\('organize-updated'/);
});

test('aplicar todas selecionáveis além de 200, exclusões, 409 e undo', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import { getOrganizationSuggestions, applyOrganizationSuggestions, undoOrganizationBatch } from './src/services/organizationService.js';
    const db = initDatabase();
    const account = db.prepare("INSERT INTO accounts (name, type) VALUES ('Conta Sintética', 'BANK')").run().lastInsertRowid;
    db.prepare("INSERT OR IGNORE INTO categories (name, type) VALUES ('Supermercado', 'EXPENSE')").run();
    const insert = db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, '2026-01-01', -1000, 'CONTINENTE EXEMPLO', 'EXPENSE')");
    for (let i = 0; i < 264; i += 1) insert.run(account);
    const before = getOrganizationSuggestions();
    let conflict = null;
    try { applyOrganizationSuggestions({ apply_all: true, expected_total: 999 }); } catch (e) { conflict = e.statusCode || e.status; }
    const excluded = before.suggestions[0].transaction_id;
    const applied = applyOrganizationSuggestions({ apply_all: true, excluded_ids: [excluded], expected_total: 263, learn: false });
    const after = getOrganizationSuggestions();
    undoOrganizationBatch(applied.batch_id);
    const undone = getOrganizationSuggestions();
    console.log(JSON.stringify({ total: before.total_suggestions, selectable: before.selectable_suggestions, conflict, applied: applied.applied, after: after.total_suggestions, undone: undone.total_suggestions }));
  `);
  assert.equal(result.total, 264); assert.equal(result.selectable, 264);
  assert.equal(result.conflict, 409); assert.equal(result.applied, 263);
  assert.equal(result.after, 1); assert.equal(result.undone, 264);
});
