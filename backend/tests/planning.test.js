// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addPeriod, expandOccurrences } from '../src/services/planningService.js';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runScenario(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-planning-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') },
    encoding: 'utf-8'
  });
  return JSON.parse(out.trim().split('\n').at(-1));
}

test('addPeriod trata fim de mês e periodicidades', () => {
  assert.equal(addPeriod('2026-01-31', 'MONTHLY'), '2026-02-28');
  assert.equal(addPeriod('2026-01-15', 'WEEKLY', 2), '2026-01-29');
  assert.equal(addPeriod('2026-11-30', 'QUARTERLY'), '2027-02-28');
  assert.equal(addPeriod('2024-02-29', 'YEARLY'), '2025-02-28');
});

test('expandOccurrences gera ocorrências dentro do horizonte', () => {
  const occ = expandOccurrences(
    { id: 1, name: 'X', amount: -100, periodicity: 'MONTHLY', interval_count: 1, next_due_date: '2026-01-10' },
    '2026-01-01',
    '2026-03-31'
  );
  assert.deepEqual(occ.map((o) => o.due_date), ['2026-01-10', '2026-02-10', '2026-03-10']);
});

test('previsão + fatura gerada sem duplicar + reconciliação confirmada', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import * as planning from './src/services/planningService.js';
    import { createTransaction } from './src/services/transactionService.js';
    const db = initDatabase();
    const accountId = db.prepare('SELECT id FROM accounts ORDER BY id LIMIT 1').get().id;
    db.prepare('UPDATE accounts SET initial_balance = 100000 WHERE id = ?').run(accountId);
    const today = new Date().toISOString().slice(0, 10);
    const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

    const sub = planning.createRecurring({
      name: 'Streaming Exemplo', amount: -1299, periodicity: 'MONTHLY',
      next_due_date: inDays(3), account_id: accountId, match_keywords: 'STREAMING EXEMPLO'
    });
    planning.createRecurring({
      name: 'Salário Exemplo', amount: 150000, periodicity: 'MONTHLY',
      next_due_date: inDays(10), account_id: accountId
    });
    const bill = planning.generateBillFromRecurring(sub.id);
    let duplicateError = null;
    try { planning.generateBillFromRecurring(sub.id); } catch (e) { duplicateError = e.status; }

    const fc = planning.forecast(30);
    const subEvents = fc.events.filter(e => e.name === 'Streaming Exemplo');

    // Movimento importado que corresponde à fatura
    const tx = createTransaction({
      account_id: accountId, date: inDays(3), amount: -1299,
      description: 'STREAMING EXEMPLO LISBOA', type: 'EXPENSE'
    });
    const suggestions = planning.reconcileSuggestions();
    const billSuggestion = suggestions.find(s => s.expected.kind === 'bill' && s.expected.id === bill.id);
    const confirmed = planning.confirmReconcile({ kind: 'bill', id: bill.id, transaction_id: tx.id });

    console.log(JSON.stringify({
      duplicateError,
      subEventCount30d: subEvents.length,
      firstEventKind: subEvents[0]?.kind,
      startBalance: fc.start_balance,
      minBalance: fc.min_balance,
      suggestionMatches: billSuggestion?.matches.length || 0,
      topScore: billSuggestion?.matches[0]?.score || 0,
      billStatus: confirmed.bill.effective_status
    }));
  `);
  assert.equal(result.duplicateError, 409);
  // Fatura gerada cobre a ocorrência: sem duplicação na previsão
  assert.equal(result.subEventCount30d, 1);
  assert.equal(result.firstEventKind, 'bill');
  assert.equal(result.startBalance, 100000);
  assert.equal(result.minBalance, 100000 - 1299);
  assert.ok(result.suggestionMatches >= 1);
  assert.ok(result.topScore >= 80);
  assert.equal(result.billStatus, 'PAID');
});
