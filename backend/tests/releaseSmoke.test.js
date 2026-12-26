// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Helper Methods
function runChild(code, dir, extraEnv = {}) {
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'financas.sqlite'), ...extraEnv },
    encoding: 'utf-8',
    timeout: 120000
  });
  return JSON.parse(out.trim().split('\n').at(-1));
}

// Main Logic
test('release smoke: utilizador limpo, importação, triagem/undo, backup/restauro e Cofre', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-release-smoke-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dirA = path.join(root, 'a');
  const dirB = path.join(root, 'b');
  fs.mkdirSync(dirA); fs.mkdirSync(dirB);
  const backupFile = path.join(root, 'backup.sqlite.enc');
  const kitFile = path.join(root, 'kit.json');

  const a = runChild(`
    import fs from 'node:fs';
    import { createApp } from './src/app.js';
    import { ensureInstanceSecret, createBootstrapCode } from './src/auth/localAuth.js';
    import { getDatabase } from './src/db/database.js';
    const secret = ensureInstanceSecret(process.env.DB_PATH);
    const server = createApp({ auth: { databasePath: process.env.DB_PATH, secret } }).listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    const health = await fetch(base + '/api/health');
    const denied = [];
    for (const p of ['/api/v1/accounts', '/api/v1/transactions', '/api/v1/automation/triage']) {
      denied.push((await fetch(base + p)).status);
    }
    const boot = await fetch(base + '/auth/bootstrap?code=' + encodeURIComponent(createBootstrapCode(secret)), { redirect: 'manual' });
    const cookie = (boot.headers.get('set-cookie') || '').split(';')[0];
    const json = (method, body) => ({ method, headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const account = await (await fetch(base + '/api/v1/accounts', json('POST', { name: 'Conta Smoke', type: 'BANK' }))).json();
    const rows = ['Data;Historico;Valor;Saldo'];
    let balance = 100000;
    for (let i = 0; i < 120; i += 1) {
      const cents = 100 + i;
      balance -= cents;
      const date = String(1 + (i % 28)).padStart(2, '0') + '/' + String(1 + Math.floor(i / 28)).padStart(2, '0') + '/2026';
      rows.push(date + ';COMPRA LOJA EXEMPLO XYZ;-' + (cents / 100).toFixed(2).replace('.', ',') + ';' + (balance / 100).toFixed(2).replace('.', ','));
    }
    const form = new FormData();
    form.append('account_id', String(account.id));
    form.append('file', new Blob([rows.join('\\n')], { type: 'text/csv' }), 'extrato.csv');
    const imported = await fetch(base + '/api/v1/imports/upload', { method: 'POST', headers: { cookie }, body: form });
    const importBody = await imported.json();
    const invariant = () => getDatabase().prepare('SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS s FROM transactions').get();
    const before = invariant();
    const triage = await (await fetch(base + '/api/v1/automation/triage', { headers: { cookie } })).json();
    const group = triage.queues.uncategorized.groups.find((g) => g.count >= 100);
    const category = getDatabase().prepare("SELECT id FROM categories WHERE type IN ('EXPENSE','BOTH') ORDER BY id LIMIT 1").get();
    let classified = null; let undone = null;
    if (group && category) {
      classified = await (await fetch(base + '/api/v1/automation/triage/classify-group',
        json('POST', { entity_key: group.entity_key, category_id: category.id, expected_count: group.count }))).json();
      undone = await (await fetch(base + '/api/v1/automation/undo/' + classified.batch_id, json('POST', {}))).json();
    }
    const afterUndo = invariant();
    const download = await fetch(base + '/api/v1/backup/download', json('POST', { passphrase: 'smoke-pass-123' }));
    fs.writeFileSync(process.env.SMOKE_BACKUP, Buffer.from(await download.arrayBuffer()));
    const kit = await (await fetch(base + '/api/v1/backup/recovery-kit', { headers: { cookie } })).json();
    fs.writeFileSync(process.env.SMOKE_KIT, JSON.stringify(kit));
    const prep = await (await fetch(base + '/api/v1/vault/prepare', json('POST', {}))).json();
    const enable = await fetch(base + '/api/v1/vault/enable', json('POST', {
      pending_id: prep.pending_id, passphrase: 'smoke-vault-123', passphrase_confirm: 'smoke-vault-123',
      recovery_key: prep.recovery_key, confirm: 'ATIVAR COFRE'
    }));
    const lock = await fetch(base + '/api/v1/vault/lock', json('POST', {}));
    const locked = await fetch(base + '/api/v1/accounts', { headers: { cookie } });
    const wrong = await fetch(base + '/api/v1/vault/unlock', json('POST', { passphrase: 'errada-errada-123' }));
    const unlock = await fetch(base + '/api/v1/vault/unlock', json('POST', { passphrase: 'smoke-vault-123' }));
    const disable = await fetch(base + '/api/v1/vault/disable', json('POST', { passphrase: 'smoke-vault-123', confirm: 'DESATIVAR COFRE' }));
    const finalInvariant = invariant();
    server.close();
    console.log(JSON.stringify({ health: health.status, denied, boot: boot.status, accountId: account.id,
      importStatus: imported.status, importBody, before, groupCount: group?.count || 0,
      classified, undone, afterUndo, download: download.status, kitKeys: Object.keys(kit),
      enable: enable.status, lock: lock.status, locked: locked.status, wrong: wrong.status,
      unlock: unlock.status, disable: disable.status, finalInvariant }));
  `, dirA, { SMOKE_BACKUP: backupFile, SMOKE_KIT: kitFile });

  assert.equal(a.health, 200);
  assert.deepEqual(a.denied, [401, 401, 401]);
  assert.equal(a.boot, 302);
  assert.equal(a.importStatus, 201, JSON.stringify(a.importBody));
  assert.equal(a.before.n, 120);
  assert.equal(a.before.s, -19140); // soma -(100..219) cêntimos, jan–mai 2026
  assert.ok(a.groupCount >= 100, `grupo triagem ${a.groupCount}`);
  assert.equal(a.classified.applied, a.groupCount);
  assert.equal(a.undone.undone, a.groupCount);
  assert.deepEqual(a.afterUndo, a.before);
  assert.equal(a.download, 200);
  assert.equal(a.enable, 200);
  assert.equal(a.locked, 423);
  assert.equal(a.wrong, 401);
  assert.equal(a.unlock, 200);
  assert.equal(a.disable, 200);
  assert.deepEqual(a.finalInvariant, a.before);

  const b = runChild(`
    import fs from 'node:fs';
    import { createApp } from './src/app.js';
    import { ensureInstanceSecret, createBootstrapCode } from './src/auth/localAuth.js';
    import { getDatabase } from './src/db/database.js';
    const secret = ensureInstanceSecret(process.env.DB_PATH);
    const server = createApp({ auth: { databasePath: process.env.DB_PATH, secret } }).listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    const boot = await fetch(base + '/auth/bootstrap?code=' + encodeURIComponent(createBootstrapCode(secret)), { redirect: 'manual' });
    const cookie = (boot.headers.get('set-cookie') || '').split(';')[0];
    const kit = JSON.parse(fs.readFileSync(process.env.SMOKE_KIT, 'utf-8'));
    const backup = fs.readFileSync(process.env.SMOKE_BACKUP);
    const restore = async (buffer, passphrase) => {
      const form = new FormData();
      form.append('confirm', 'RESTAURAR');
      form.append('passphrase', passphrase);
      form.append('file', new Blob([buffer]), 'backup.sqlite.enc');
      const res = await fetch(base + '/api/v1/backup/restore', { method: 'POST', headers: { cookie }, body: form });
      return res.status;
    };
    const tampered = Buffer.from(backup); tampered[tampered.length - 1] ^= 0xff;
    const tamperedStatus = await restore(tampered, 'smoke-pass-123');
    const wrongStatus = await restore(backup, 'errada-errada-123');
    const kitImport = await fetch(base + '/api/v1/backup/recovery-kit/import', {
      method: 'POST', headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ confirm: 'IMPORTAR', kit })
    });
    const okStatus = await restore(backup, 'smoke-pass-123');
    const db = getDatabase();
    const invariant = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS s FROM transactions').get();
    const integrity = db.pragma('integrity_check')[0].integrity_check;
    const fk = db.pragma('foreign_key_check').length;
    server.close();
    console.log(JSON.stringify({ kitImport: kitImport.status, tamperedStatus, wrongStatus, okStatus, invariant, integrity, fk }));
  `, dirB, { SMOKE_BACKUP: backupFile, SMOKE_KIT: kitFile });

  assert.equal(b.kitImport, 200);
  assert.ok(b.tamperedStatus >= 400, `adulterado ${b.tamperedStatus}`);
  assert.ok(b.wrongStatus >= 400, `pass errada ${b.wrongStatus}`);
  assert.equal(b.okStatus, 200);
  assert.deepEqual(b.invariant, a.before);
  assert.equal(b.integrity, 'ok');
  assert.equal(b.fk, 0);
});

test('release smoke: upgrade schema v1.1.4, .pre-v3.bak, integridade e rollback', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-release-upgrade-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const r = runChild(`
    import fs from 'node:fs';
    import Database from 'better-sqlite3';
    const old = new Database(process.env.DB_PATH);
    old.exec(\`
      CREATE TABLE accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL, parser_type TEXT NOT NULL DEFAULT 'MANUAL', initial_balance INTEGER NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'EUR', is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#64748B', icon TEXT NOT NULL DEFAULT 'tag',
        created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE people (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL DEFAULT 'PERSON', match_keywords TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE transactions (id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id), category_id INTEGER REFERENCES categories(id),
        person_id INTEGER REFERENCES people(id), date TEXT NOT NULL, amount INTEGER NOT NULL,
        description TEXT NOT NULL, notes TEXT, type TEXT NOT NULL,
        linked_transaction_id INTEGER REFERENCES transactions(id), external_hash TEXT,
        source TEXT NOT NULL DEFAULT 'MANUAL', created_at TEXT NOT NULL DEFAULT (datetime('now')));
    \`);
    const acc = old.prepare("INSERT INTO accounts (name, type) VALUES ('Conta Antiga', 'BANK')").run().lastInsertRowid;
    const insert = old.prepare('INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, ?, ?, ?, ?)');
    old.transaction(() => {
      for (let i = 0; i < 120; i += 1) {
        insert.run(acc, '2026-01-' + String(1 + (i % 28)).padStart(2, '0'), -(100 + i), 'COMPRA ANTIGA ' + i, 'EXPENSE');
      }
    })();
    const before = old.prepare('SELECT COUNT(*) AS n, SUM(amount) AS s FROM transactions').get();
    old.close();
    const { initDatabase, closeDatabase } = await import('./src/db/database.js');
    const db = initDatabase();
    const after = db.prepare('SELECT COUNT(*) AS n, SUM(amount) AS s FROM transactions').get();
    const result = { before, after, version: db.pragma('user_version', { simple: true }),
      integrity: db.pragma('integrity_check')[0].integrity_check,
      fk: db.pragma('foreign_key_check').length,
      bakExists: fs.existsSync(process.env.DB_PATH + '.pre-v3.bak') };
    closeDatabase();
    const bak = new Database(process.env.DB_PATH + '.pre-v3.bak', { readonly: true });
    result.rollback = bak.prepare('SELECT COUNT(*) AS n, SUM(amount) AS s FROM transactions').get();
    result.rollbackVersion = bak.pragma('user_version', { simple: true });
    result.rollbackIntegrity = bak.pragma('integrity_check')[0].integrity_check;
    bak.close();
    console.log(JSON.stringify(result));
  `, dir);
  assert.deepEqual(r.before, { n: 120, s: -19140 });
  assert.deepEqual(r.after, r.before);
  assert.equal(r.version, 3);
  assert.equal(r.integrity, 'ok');
  assert.equal(r.fk, 0);
  assert.equal(r.bakExists, true);
  assert.deepEqual(r.rollback, r.before);
  assert.equal(r.rollbackVersion, 0);
  assert.equal(r.rollbackIntegrity, 'ok');
});
