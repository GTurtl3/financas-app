// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runScenario(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-audit-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') },
    encoding: 'utf-8'
  });
  return JSON.parse(out.trim().split('\n').at(-1));
}

test('estatísticas excluem transferências internas e TRANSFER do fluxo', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import { getPeriodsStats, getStatsOverview } from './src/services/statsService.js';
    const db = initDatabase();
    const santander = db.prepare("INSERT INTO accounts (name, type) VALUES ('Santander', 'BANK')").run().lastInsertRowid;
    const revolut = db.prepare("INSERT INTO accounts (name, type) VALUES ('Revolut', 'REVOLUT')").run().lastInsertRowid;
    const insert = db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, ?, ?, ?, ?)");
    insert.run(santander, '2018-03-01', 200000, 'SALARIO EMPRESA', 'INCOME');
    insert.run(santander, '2018-03-02', -50000, 'TRF IMED REVOLUT', 'EXPENSE');
    insert.run(revolut, '2018-03-02', 50000, 'REVOLUT TOP-UP SANTANDER', 'INCOME');
    insert.run(santander, '2018-03-05', -30000, 'COMPRA SUPERMERCADO', 'EXPENSE');
    insert.run(santander, '2018-03-06', -10000, 'TRANSFERENCIA INTERNA', 'TRANSFER');
    insert.run(revolut, '2018-03-06', 10000, 'TRANSFERENCIA INTERNA', 'TRANSFER');
    const annual = getPeriodsStats({ granularity: 'YEAR', mode: 'REAL_COST' });
    const cash = getStatsOverview({ mode: 'CASH_FLOW' });
    console.log(JSON.stringify({ annual: annual.totals, periods: annual.periods, cash: cash.totals }));
  `);
  assert.equal(result.annual.income, 200000);
  assert.equal(result.annual.expense, 30000);
  assert.equal(result.annual.internal_transfers_excluded.pairs, 1);
  assert.equal(result.periods[0].income, 200000);
  assert.equal(result.cash.income, 200000);
  assert.equal(result.cash.expense, 30000);
});

test('preview resume conta, período, totais, saldos, duplicados e avisos', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import { previewStatementFile, importStatementFile } from './src/services/importService.js';
    const db = initDatabase();
    const account = db.prepare("INSERT INTO accounts (name, type, parser_type) VALUES ('Santander', 'BANK', 'SANTANDER')").run().lastInsertRowid;
    db.prepare("INSERT INTO accounts (name, type, parser_type) VALUES ('Santander ...9020', 'BANK', 'SANTANDER')").run();
    const csv = [
      'Data Operação;Descrição;Montante;Saldo',
      '01/01/2026;SALARIO;1000,00;1500,00',
      '02/01/2026;COMPRA LOJA;-100,00;1400,00',
      '03/01/2026;COMPRA CAFE;-5,00;1395,00'
    ].join('\\n');
    const buffer = Buffer.from(csv, 'utf-8');
    const first = previewStatementFile({ fileBuffer: buffer, originalName: 'santander.csv', accountId: Number(account) });
    importStatementFile({ accountId: Number(account), fileBuffer: buffer, originalName: 'santander.csv' });
    const second = previewStatementFile({ fileBuffer: buffer, originalName: 'santander.csv', accountId: Number(account) });
    const count = db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n;
    console.log(JSON.stringify({ first, second, count }));
  `);
  assert.equal(result.first.summary.movements, 3);
  assert.equal(result.first.summary.total_in, 100000);
  assert.equal(result.first.summary.total_out, -10500);
  assert.equal(result.first.summary.opening_balance, 50000);
  assert.equal(result.first.summary.closing_balance, 139500);
  assert.equal(result.first.account_check.detected.suggested_name, 'Santander');
  assert.ok(result.first.summary.warnings.includes('SIMILAR_ACCOUNT'));
  assert.equal(result.second.summary.duplicates_estimate.quarantine_estimate, 3);
  assert.ok(result.second.summary.warnings.includes('DUPLICATES_LIKELY'));
  assert.ok(result.second.summary.warnings.includes('PERIOD_OVERLAP'));
  assert.equal(result.second.samples.first.length, 3);
  assert.equal(result.count, 3);
});
