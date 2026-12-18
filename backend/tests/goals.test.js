import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('objetivos: progresso, ritmo, previsão, contribuição ligada a movimento', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-goals-'));
  const code = `
    import { initDatabase } from './src/db/database.js';
    import * as goals from './src/services/goalService.js';
    const db = initDatabase();
    const accountId = db.prepare("SELECT id FROM accounts LIMIT 1").get().id;
    const tx = db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, '2026-01-05', -10000, 'POUPANCA EXEMPLO', 'TRANSFER')").run(accountId);
    const goal = goals.createGoal({ name: 'Fundo exemplo', target_cents: 120000, deadline: '2027-01-01', account_id: accountId });
    goals.addContribution(goal.id, { amount_cents: 10000, date: '2026-01-05', transaction_id: Number(tx.lastInsertRowid) });
    goals.addContribution(goal.id, { amount_cents: 20000, date: '2026-02-05' });
    const listed = goals.listGoals()[0];
    let invalid = null;
    try { goals.addContribution(goal.id, { amount_cents: 0, date: '2026-02-06' }); } catch (e) { invalid = e.status; }
    initDatabase();
    console.log(JSON.stringify({ saved: listed.saved_cents, remaining: listed.remaining_cents,
      progress: listed.progress_percent, pace: listed.monthly_pace_cents,
      forecast: listed.forecast_date, required: listed.required_monthly_cents,
      linked: listed.contributions[0].transaction_id, invalid }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir, env: { ...process.env, DB_PATH: path.join(dir, 't.sqlite') }, encoding: 'utf-8' });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(r.saved, 30000); assert.equal(r.remaining, 90000); assert.equal(r.progress, 25);
  assert.ok(r.pace > 0); assert.ok(r.forecast); assert.ok(r.required > 0);
  assert.ok(r.linked > 0); assert.equal(r.invalid, 400);
});
