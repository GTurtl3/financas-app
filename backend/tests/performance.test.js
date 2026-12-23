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

// Benchmark sintético grande: badge/dashboard não podem bloquear a app.
test('performance: badge e dashboard rápidos com 60k movimentos', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-perf-'));
  const code = `
    import { initDatabase } from './src/db/database.js';
    import { getDashboardSummary, getStatsOverview } from './src/services/statsService.js';
    import { getQuarantineCount } from './src/services/importService.js';
    import { getOrganizationSuggestions } from './src/services/organizationService.js';
    const db = initDatabase();
    const account = db.prepare("INSERT INTO accounts (name, type) VALUES ('Sintética', 'BANK')").run().lastInsertRowid;
    db.prepare("INSERT OR IGNORE INTO categories (name, type) VALUES ('Supermercado', 'EXPENSE')").run();
    const category = db.prepare("SELECT id FROM categories WHERE name = 'Supermercado'").get().id;
    const person = db.prepare('INSERT INTO people (name, type, match_keywords) VALUES (?, ?, ?)');
    for (let i = 0; i < 300; i += 1) person.run('Pessoa ' + i, 'ENTITY', 'LOJA ' + i);
    const rule = db.prepare("INSERT INTO categorization_rules (keyword, match_type, category_id, priority, is_active) VALUES (?, 'CONTAINS', ?, 10, 1)");
    for (let i = 0; i < 200; i += 1) rule.run('LOJA ' + i, category);
    const insert = db.prepare("INSERT INTO transactions (account_id, category_id, date, amount, description, type) VALUES (?, ?, ?, ?, ?, 'EXPENSE')");
    db.transaction(() => {
      for (let i = 0; i < 60000; i += 1) {
        const date = (2018 + (i % 9)) + '-' + String(1 + (i % 12)).padStart(2, '0') + '-' + String(1 + (i % 28)).padStart(2, '0');
        insert.run(account, i >= 56600 ? null : category, date, -1000 - (i % 5000), 'COMPRA LOJA ' + (i % 500) + ' LISBOA REF ' + i);
      }
    })();
    const timed = (fn) => { const start = Date.now(); const value = fn(); return { ms: Date.now() - start, value }; };
    const dashboard = timed(() => getDashboardSummary({ month: '2026-12' }));
    const overview = timed(() => getStatsOverview({}));
    const badge = timed(() => getQuarantineCount());
    const suggestions = timed(() => getOrganizationSuggestions(5));
    const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all().map((r) => r.name);
    console.log(JSON.stringify({
      dashboardMs: dashboard.ms, overviewMs: overview.ms, overviewExpense: overview.value.totals.expense, badgeMs: badge.ms, suggestionsMs: suggestions.ms,
      uncategorized: dashboard.value.uncategorized_count,
      badge: badge.value, totalSuggestions: suggestions.value.total_suggestions, indexes
    }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') },
    encoding: 'utf-8',
    timeout: 60000
  });
  const result = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(result.uncategorized, 3400);
  assert.deepEqual(result.badge, { pending: 0, uncategorized: 3400, suggestions: null, organize_pending: 3400 });
  assert.ok(result.dashboardMs < 3000, `dashboard ${result.dashboardMs}ms`);
  // Overview com agregações SQL a 60k: verde e reconciliado (despesa total).
  assert.ok(result.overviewMs < 3000, `overview ${result.overviewMs}ms`);
  assert.equal(result.overviewExpense, 209970000);
  assert.ok(result.badgeMs < 1000, `badge ${result.badgeMs}ms`);
  assert.ok(result.suggestionsMs < 10000, `suggestions ${result.suggestionsMs}ms`);
  for (const index of ['idx_transactions_date_id', 'idx_transactions_uncategorized', 'idx_debts_transaction_direction']) {
    assert.ok(result.indexes.includes(index), index);
  }
  const api = fs.readFileSync(path.join(rootDir, 'frontend/src/services/apiClient.js'), 'utf-8');
  assert.match(api, /AbortController/);
  assert.match(api, /timeoutMs = 15000/);
});
