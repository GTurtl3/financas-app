import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('investimentos: rentabilidade, dividendos, import preços e património', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-inv-'));
  const code = `
    import { initDatabase } from './src/db/database.js';
    import * as inv from './src/services/investmentService.js';
    import * as nw from './src/services/netWorthService.js';
    initDatabase();
    const pos = inv.createPosition({ symbol: 'EXEMPLO', name: 'ETF Exemplo', quantity: 10.5, avg_cost_cents: 10000, current_price_cents: 12000 });
    inv.addDividend(pos.id, { amount_cents: 2500, date: '2026-03-01' });
    const imported = inv.importPrices('EXEMPLO;130,00\\nDESCONHECIDO;1,00');
    const listed = inv.listPositions();
    const summary = nw.getSummary();
    initDatabase();
    console.log(JSON.stringify({ value: listed.positions[0].value_cents, cost: listed.positions[0].cost_basis_cents,
      gain: listed.positions[0].gain_cents, dividends: listed.totals.dividends_cents,
      imported, netWorthInvestments: summary.investments_cents }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir, env: { ...process.env, DB_PATH: path.join(dir, 't.sqlite') }, encoding: 'utf-8' });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(r.cost, 105000);
  assert.equal(r.value, 136500);
  assert.equal(r.gain, 31500);
  assert.equal(r.dividends, 2500);
  assert.equal(r.imported.updated, 1);
  assert.deepEqual(r.imported.unknown, ['DESCONHECIDO']);
  assert.equal(r.netWorthInvestments, 136500);
});
