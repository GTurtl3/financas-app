import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { amortizationSchedule } from '../src/services/loanService.js';
const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('amortização: prestação, juros e saldo final zero', () => {
  const schedule = amortizationSchedule({ principal_cents: 1200000, annual_rate_bps: 600, term_months: 12, start_date: '2026-01-01' });
  assert.equal(schedule.rows.length, 12);
  assert.equal(schedule.rows.at(-1).balance_cents, 0);
  assert.equal(schedule.rows.reduce((s, r) => s + r.principal_cents, 0), 1200000);
  assert.ok(schedule.total_interest_cents > 0);
  assert.ok(schedule.monthly_payment_cents > 100000);
  const zero = amortizationSchedule({ principal_cents: 120000, annual_rate_bps: 0, term_months: 12, start_date: '2026-01-01' });
  assert.equal(zero.monthly_payment_cents, 10000);
  assert.equal(zero.total_interest_cents, 0);
});
test('crédito: pagamento reduz saldo e entra no património', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-loans-'));
  const code = `
    import { initDatabase } from './src/db/database.js';
    import * as loans from './src/services/loanService.js';
    import * as nw from './src/services/netWorthService.js';
    initDatabase();
    const loan = loans.createLoan({ name: 'Credito exemplo', principal_cents: 120000, annual_rate_percent: 0, term_months: 12, start_date: '2026-01-01' });
    loans.addPayment(loan.id, { amount_cents: 10000, date: '2026-02-01' });
    const listed = loans.listLoans()[0];
    console.log(JSON.stringify({ outstanding: listed.outstanding_cents, paid: listed.paid_cents,
      netWorthDebts: nw.getSummary().debts_cents }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir, env: { ...process.env, DB_PATH: path.join(dir, 't.sqlite') }, encoding: 'utf-8' });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(r.outstanding, 110000);
  assert.equal(r.paid, 10000);
  assert.equal(r.netWorthDebts, 110000);
});
