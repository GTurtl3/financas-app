import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compoundInterest } from '../src/services/reportService.js';
const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('simulador juros compostos', () => {
  const zero = compoundInterest({ initial_cents: 100000, monthly_cents: 10000, annual_rate_percent: 0, years: 1 });
  assert.equal(zero.final_cents, 220000);
  assert.equal(zero.interest_cents, 0);
  const withRate = compoundInterest({ initial_cents: 100000, monthly_cents: 10000, annual_rate_percent: 12, years: 10 });
  assert.ok(withRate.final_cents > withRate.contributed_cents);
  assert.equal(withRate.yearly.length, 10);
});
test('relatório mensal/anual, CSV, IRS e custo subscrições', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-reports-'));
  const code = `
    import { initDatabase } from './src/db/database.js';
    import * as reports from './src/services/reportService.js';
    const db = initDatabase();
    const accountId = db.prepare("SELECT id FROM accounts LIMIT 1").get().id;
    const cat = db.prepare("SELECT id FROM categories WHERE type IN ('EXPENSE','BOTH') LIMIT 1").get();
    db.prepare("INSERT INTO transactions (account_id, category_id, date, amount, description, type) VALUES (?, ?, '2026-01-05', 200000, 'SALARIO EXEMPLO', 'INCOME')").run(accountId, cat?.id || null);
    db.prepare("INSERT INTO transactions (account_id, category_id, date, amount, description, type) VALUES (?, ?, '2026-01-06', -50000, 'RENDA EXEMPLO', 'EXPENSE')").run(accountId, cat?.id || null);
    db.prepare("INSERT INTO recurring_payments (name, amount, periodicity, next_due_date) VALUES ('Streaming Exemplo', -1000, 'MONTHLY', '2026-02-01')").run();
    const monthly = reports.periodReport(2026, 1);
    const annual = reports.periodReport(2026);
    const csv = reports.reportCsv(2026, 1);
    const irs = reports.irsSummary(2026);
    const subs = reports.subscriptionsAnnualCost();
    console.log(JSON.stringify({ monthly, annualNet: annual.net_cents, csvHead: csv.split('\\n')[0],
      irsIncome: irs.income_cents, disclaimer: irs.disclaimer.includes('não é documento fiscal'),
      subsTotal: subs.total_annual_cents }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir, env: { ...process.env, DB_PATH: path.join(dir, 't.sqlite') }, encoding: 'utf-8' });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(r.monthly.income_cents, 200000);
  assert.equal(r.monthly.expenses_cents, 50000);
  assert.equal(r.monthly.net_cents, 150000);
  assert.equal(r.monthly.savings_rate_percent, 75);
  assert.equal(r.annualNet, 150000);
  assert.ok(r.csvHead.includes('2026-01'));
  assert.equal(r.irsIncome, 200000);
  assert.equal(r.disclaimer, true);
  assert.equal(r.subsTotal, 12000);
});
