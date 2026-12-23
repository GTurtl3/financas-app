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

test('auditoria: incompatibilidades, TRF bruto, reconciliação saldo/fluxo', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import { getStatsOverview } from './src/services/statsService.js';
    const db = initDatabase();
    const account = Number(db.prepare("INSERT INTO accounts (name, type, initial_balance) VALUES ('Banco', 'BANK', 100000)").run().lastInsertRowid);
    const incomeCat = db.prepare("SELECT id FROM categories WHERE type = 'INCOME' LIMIT 1").get().id;
    const insert = db.prepare("INSERT INTO transactions (account_id, category_id, date, amount, description, type) VALUES (?, ?, ?, ?, ?, ?)");
    insert.run(account, null, '2018-01-05', 3000000, 'SALARIO', 'INCOME');
    insert.run(account, null, '2018-01-06', -2900000, 'TRF PARA OUTRA CONTA', 'EXPENSE');
    insert.run(account, null, '2018-01-07', 2850000, 'TRF DE OUTRA CONTA', 'INCOME');
    insert.run(account, incomeCat, '2018-02-01', -50000, 'COMPRA CATEGORIA RECEITA', 'EXPENSE');
    insert.run(account, null, '2018-02-02', 40000, 'DESPESA POSITIVA', 'EXPENSE');
    insert.run(account, null, '2018-02-03', -20000, 'TRANSFERENCIA INTERNA', 'TRANSFER');
    insert.run(account, null, '2018-03-01', -2800000, 'COMPRA GRANDE', 'EXPENSE');
    const overview = getStatsOverview({ mode: 'REAL_COST' });
    console.log(JSON.stringify({ totals: overview.totals, audit: overview.audit }));
  `);
  // Despesa positiva excluída (antes contava 400€ de despesa via abs).
  // TRF sem categoria e sem par fora de entradas/despesas (fluxo bruto).
  assert.equal(result.totals.income, 3000000);
  assert.equal(result.totals.expense, 2850000);
  assert.equal(result.totals.internal_transfers_excluded.trf_unpaired.count, 2);
  const codes = result.audit.anomalies.map((a) => a.code);
  assert.ok(codes.includes('CATEGORY_TYPE_MISMATCH'));
  assert.ok(codes.includes('SIGN_TYPE_MISMATCH'));
  assert.ok(codes.includes('TRANSFER_LIKE_GROSS'));
  assert.ok(codes.includes('LARGE_MOVEMENTS'));
  assert.ok(codes.includes('GROSS_CHURN_YEAR'));
  const rec = result.audit.reconciliation;
  assert.equal(rec.movements_sum, 120000);
  assert.equal(rec.flow_net, 150000);
  assert.equal(rec.difference, -30000);
  assert.equal(rec.components.TRANSFERS, -20000);
  assert.equal(rec.components.INTERNAL_TRANSFERS_EXCLUDED, -50000);
  assert.equal(rec.components.SIGN_TYPE_MISMATCH, 40000);
  assert.equal(rec.balance_check, 0);
  assert.equal(rec.accounts_current_balance, 220000);
});
