// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { previousMonth, daysLeftInMonth } from '../src/services/budgetService.js';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('previousMonth e daysLeftInMonth', () => {
  assert.equal(previousMonth('2026-01'), '2025-12');
  assert.equal(previousMonth('2026-03'), '2026-02');
  assert.equal(daysLeftInMonth('2026-02', new Date('2026-02-10T12:00:00Z')), 19);
  assert.equal(daysLeftInMonth('2026-01', new Date('2026-02-10T12:00:00Z')), 0);
});

test('orçamento categoria com rollover + tag com alerta, duplicado rejeitado', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-budgets-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { initDatabase } from './src/db/database.js';
    import * as budgets from './src/services/budgetService.js';
    import { createTransaction } from './src/services/transactionService.js';
    import { createTag } from './src/services/tagService.js';
    const db = initDatabase();
    const accountId = db.prepare('SELECT id FROM accounts ORDER BY id LIMIT 1').get().id;
    const categoryId = db.prepare("SELECT id FROM categories WHERE name = 'Supermercado'").get().id;
    const now = new Date();
    const month = now.toISOString().slice(0, 7);
    const prev = budgets.previousMonth(month);

    budgets.createBudget({ category_id: categoryId, monthly_limit: 30000, rollover_enabled: true });
    let duplicateError = null;
    try { budgets.createBudget({ category_id: categoryId, monthly_limit: 1000 }); }
    catch (e) { duplicateError = e.status; }

    // Mês anterior: gastou 100€ de 300€ -> rollover +200€
    createTransaction({ account_id: accountId, category_id: categoryId, date: prev + '-05',
      amount: -10000, description: 'Mercado Sintético', type: 'EXPENSE' });
    // Mês atual: 240€ (48% do limite efetivo 500€; 80% sem rollover)
    createTransaction({ account_id: accountId, category_id: categoryId, date: month + '-05',
      amount: -24000, description: 'Mercado Sintético 2', type: 'EXPENSE' });

    const tag = createTag({ name: 'TesteBudget', color: '#111111' });
    budgets.createBudget({ tag_id: tag.id, monthly_limit: 10000, rollover_enabled: false });
    createTransaction({ account_id: accountId, date: month + '-06', amount: -8500,
      description: 'Compra Tag Sintética', type: 'EXPENSE', tag_ids: [tag.id] });

    const status = budgets.budgetStatus(month);
    const cat = status.items.find(i => i.category_id === categoryId);
    const tagItem = status.items.find(i => i.tag_id === tag.id);
    console.log(JSON.stringify({
      duplicateError,
      catSpent: cat.spent, catRollover: cat.rollover, catEffective: cat.effective_limit,
      catPercent: cat.percent, catAlert: cat.alert, catDaily: cat.daily_allowance,
      tagSpent: tagItem.spent, tagPercent: tagItem.percent, tagAlert: tagItem.alert
    }));
  `], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') },
    encoding: 'utf-8'
  });
  const result = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(result.duplicateError, 409);
  assert.equal(result.catSpent, 24000);
  assert.equal(result.catRollover, 20000);
  assert.equal(result.catEffective, 50000);
  assert.equal(result.catPercent, 48);
  assert.equal(result.catAlert, 'OK');
  assert.ok(result.catDaily > 0);
  assert.equal(result.tagSpent, 8500);
  assert.equal(result.tagPercent, 85);
  assert.equal(result.tagAlert, 'WARNING');
});
