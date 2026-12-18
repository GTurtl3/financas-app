// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('insights: subida de preço, anomalia, anual/CSV, custo por pessoa', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-insights-'));
  const code = `
    import { initDatabase } from './src/db/database.js';
    import { createTransaction } from './src/services/transactionService.js';
    import * as planning from './src/services/planningService.js';
    import * as insights from './src/services/insightsService.js';
    const db = initDatabase();
    const accountId = db.prepare('SELECT id FROM accounts ORDER BY id LIMIT 1').get().id;
    const categoryId = db.prepare("SELECT id FROM categories WHERE type IN ('EXPENSE','BOTH') ORDER BY id LIMIT 1").get().id;
    const personId = db.prepare("INSERT INTO people (name) VALUES ('Entidade Exemplo')").run().lastInsertRowid;

    planning.createRecurring({ name: 'Streaming Exemplo', amount: -1299, periodicity: 'MONTHLY', next_due_date: '2026-12-01', account_id: accountId, match_keywords: 'STREAMING EXEMPLO' });
    for (const [date, amount] of [['2026-09-01', -999], ['2026-10-01', -999], ['2026-11-01', -999], ['2026-12-01', -1299]]) {
      createTransaction({ account_id: accountId, category_id: categoryId, date, description: 'STREAMING EXEMPLO', amount, type: 'EXPENSE' });
    }
    // Anomalia: 3 meses ~50€, mês de referência 300€
    for (const date of ['2026-09-10', '2026-10-10', '2026-11-10']) {
      createTransaction({ account_id: accountId, category_id: categoryId, date, description: 'COMPRA EXEMPLO', amount: -5000, type: 'EXPENSE' });
    }
    createTransaction({ account_id: accountId, category_id: categoryId, person_id: Number(personId), date: '2026-12-10', description: 'COMPRA GRANDE EXEMPLO', amount: -30000, type: 'EXPENSE' });

    const rises = insights.priceRises();
    const anomalies = insights.anomalies(new Date('2026-12-15'));
    const annual = insights.annualReport(2026);
    const csv = insights.annualCsv(2026);
    const persons = insights.personCosts();
    console.log(JSON.stringify({
      rise: rises[0] || null,
      anomaly: anomalies[0] || null,
      annualCount: annual.totals.count,
      csvLines: csv.split('\\n').length,
      csvHeader: csv.split('\\n')[0],
      personTotal: persons[0]?.total
    }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') },
    encoding: 'utf-8'
  });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  assert.ok(r.rise);
  assert.equal(r.rise.increase_percent, 30);
  assert.ok(r.anomaly);
  assert.ok(r.anomaly.ratio >= 2);
  assert.equal(r.annualCount, 8);
  assert.equal(r.csvLines, 9);
  assert.ok(r.csvHeader.includes('Valor (EUR)'));
  assert.equal(r.personTotal, 30000);
});
