// Início sem mês pedido abre no último mês com dados, não num mês
// corrente vazio; mês explícito continua respeitado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('dashboard sem mês usa último mês com movimentos', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-dash-month-'));
  try {
    const code = `
      import { initDatabase, getDatabase } from './src/db/database.js';
      initDatabase();
      const db = getDatabase();
      db.prepare("INSERT INTO accounts (name, type, currency, is_active) VALUES ('Conta', 'BANK', 'EUR', 1)").run();
      const accountId = db.prepare('SELECT id FROM accounts').get().id;
      db.prepare("INSERT INTO transactions (account_id, date, amount, type, description) VALUES (?, '2026-11-15', 12300, 'INCOME', 'Teste')").run(accountId);
      const { getDashboardSummary } = await import('./src/services/statsService.js');
      const auto = getDashboardSummary({});
      const explicit = getDashboardSummary({ month: '2026-12' });
      console.log(JSON.stringify({
        autoMonth: auto.current_month.month,
        latest: auto.latest_transaction_month,
        autoIncome: auto.current_month.income,
        explicitMonth: explicit.current_month.month
      }));
    `;
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: backendDir,
      env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') },
      encoding: 'utf-8',
      timeout: 60000
    });
    const result = JSON.parse(out.trim().split('\n').at(-1));
    assert.equal(result.autoMonth, '2026-11');
    assert.equal(result.latest, '2026-11');
    assert.equal(result.autoIncome, 12300);
    assert.equal(result.explicitMonth, '2026-12');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
