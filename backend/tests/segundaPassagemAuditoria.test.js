import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { authorizeApiAccess, sanitizeReadAggregate } from '../src/auth/apiTokens.js';
import { validateDatabaseBuffer } from '../src/db/database.js';
import { createIdempotency } from '../src/middleware/idempotency.js';

test('write não lê auditoria nem exporta CSV; read só agregados sanitizados', () => {
  assert.equal(authorizeApiAccess({ scope: 'write' }, 'GET', '/v1/audit'), false);
  assert.equal(authorizeApiAccess({ scope: 'write' }, 'GET', '/v1/insights/annual.csv'), false);
  assert.equal(authorizeApiAccess({ scope: 'write' }, 'GET', '/v1/transactions'), true);
  assert.deepEqual(sanitizeReadAggregate({
    totals: { expense: 10 }, accounts: [{ name: 'X' }],
    recent_transactions: [{ description: 'Y' }], by_category: [{ name: 'Casa', total: 10 }],
    top_profiles: [{ name: 'Pessoa', total: 1 }], by_profile: [{ name: 'Pessoa' }],
    by_account: [{ account: 'Conta', total: 1 }], price_rises: [{ name: 'X', latest_amount: 1 }]
  }), { totals: { expense: 10 }, by_category: [{ name: 'Casa', total: 10 }] });
});

test('restauro rejeita trigger permitido com corpo malicioso', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-trigger-'));
  const file = path.join(dir, 'x.sqlite');
  const db = new Database(file);
  db.exec(`CREATE TABLE accounts(id INTEGER PRIMARY KEY,name TEXT,type TEXT);
    CREATE TABLE transactions(id INTEGER PRIMARY KEY,account_id INTEGER,date TEXT,amount INTEGER,description TEXT,type TEXT,confidence INTEGER);
    CREATE TABLE audit_log(id INTEGER PRIMARY KEY,action TEXT);
    CREATE TRIGGER trg_tx_confidence_range_insert AFTER INSERT ON transactions
    BEGIN UPDATE transactions SET confidence=0 WHERE id=NEW.id; DELETE FROM audit_log; END;`);
  const buffer = db.serialize(); db.close();
  assert.throws(() => validateDatabaseBuffer(buffer), /triggers\/views inesperados/);
});

test('idempotência separa token de sessão local e aceita JSON profundo', async () => {
  const mw = createIdempotency().middleware('x');
  const run = (req) => new Promise((resolve) => {
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; },
      getHeader() { return null; }, on() {}, json(body) { this.body = body; this.end(); return this; },
      send(body) { this.body = body; this.end(); return this; }, end() { resolve(this); },
      status(code) { this.statusCode = code; return this; } };
    mw(req, res, () => res.json({ ok: true }));
  });
  let deep = {}; let cur = deep;
  for (let i = 0; i < 80; i += 1) { cur.next = {}; cur = cur.next; }
  const base = { headers: { 'idempotency-key': 'same' }, body: deep };
  assert.equal((await run({ ...base, apiAccess: { id: 'a' } })).statusCode, 200);
  const second = await run({ ...base, apiAccess: { id: 'b' } });
  assert.equal(second.statusCode, 200);
  assert.equal(second.headers['Idempotency-Replayed'], undefined);
});
