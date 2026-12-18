import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('património: resumo, itens, snapshot upsert e migração idempotente', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-nw-'));
  const code = `
    import { initDatabase } from './src/db/database.js';
    import * as nw from './src/services/netWorthService.js';
    const db = initDatabase();
    db.prepare("INSERT INTO accounts (name, type, parser_type, initial_balance) VALUES ('Banco Teste', 'BANK', 'GENERIC', 100000)").run();
    nw.createItem({ name: 'Carro exemplo', kind: 'ASSET', category: 'VEHICLE', value_cents: 500000 });
    nw.createItem({ name: 'Divida exemplo', kind: 'LIABILITY', value_cents: 20000 });
    const person = db.prepare("INSERT INTO people (name) VALUES ('Pessoa Exemplo')").run();
    const debt = db.prepare("INSERT INTO debts (person_id, direction, amount, description, date) VALUES (?, 'I_OWE', 30000, 'exemplo', '2026-01-01')").run(person.lastInsertRowid);
    db.prepare("INSERT INTO debt_settlements (person_id, debt_id, direction, payment_method, amount, date) VALUES (?, ?, 'I_PAID', 'CASH', 10000, '2026-01-02')").run(person.lastInsertRowid, debt.lastInsertRowid);
    const summary = nw.getSummary();
    const snap1 = nw.createSnapshot('2026-01-10');
    nw.createItem({ name: 'Extra', kind: 'ASSET', value_cents: 1000 });
    const snap2 = nw.createSnapshot('2026-01-10');
    initDatabase();
    console.log(JSON.stringify({ summary, snapTotal: snap1.total_cents, snap2Total: snap2.total_cents,
      snapshots: nw.listSnapshots().length }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir, env: { ...process.env, DB_PATH: path.join(dir, 't.sqlite') }, encoding: 'utf-8' });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(r.summary.accounts_cents, 100000);
  assert.equal(r.summary.assets_cents, 500000);
  assert.equal(r.summary.liabilities_cents, 20000);
  assert.equal(r.summary.debts_cents, 20000);
  assert.equal(r.summary.total_cents, 560000);
  assert.equal(r.snapshots, 1);
  assert.equal(r.snap2Total, r.snapTotal + 1000);
});
