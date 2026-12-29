// Checklist Gemini S2/S5/S9/S12: PIN rate-limit só falhas, CSP explícita,
// redação de logs. Docker/i18n/índices já cobertos (auditoria 2026-12-29).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { ensureInstanceSecret, createBootstrapCode } from '../src/auth/localAuth.js';
import { redactSensitive } from '../src/utils/redact.js';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

async function startApp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-sec-'));
  const databasePath = path.join(dir, 'financas.sqlite');
  const secret = ensureInstanceSecret(databasePath);
  const app = createApp({ auth: { databasePath, secret } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { base: `http://127.0.0.1:${server.address().port}`, secret };
}

test('CSP/headers explícitos sem unsafe-inline em scripts', async (t) => {
  const { base } = await startApp(t);
  const res = await fetch(`${base}/api/health`);
  const csp = res.headers.get('content-security-policy') || '';
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(res.headers.get('referrer-policy'));
});

test('PIN: 5 falhas bloqueiam com 429 + Retry-After; sucesso não conta', async (t) => {
  const { base, secret } = await startApp(t);
  const boot = await fetch(`${base}/auth/bootstrap?code=${encodeURIComponent(createBootstrapCode(secret))}`, { redirect: 'manual' });
  const cookie = (boot.headers.get('set-cookie') || '').split(';')[0];
  const post = (p, body) => fetch(`${base}${p}`, {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  assert.equal((await post('/api/auth/pin', { pin: '123456', auto_lock_minutes: 15 })).status, 200);
  await post('/api/auth/lock', {});
  for (let i = 0; i < 5; i += 1) {
    assert.equal((await post('/api/auth/unlock', { pin: '999999' })).status, 401, `falha ${i + 1}`);
  }
  const blocked = await post('/api/auth/unlock', { pin: '123456' });
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
});

test('redactSensitive remove IBAN, tokens e sequências longas', () => {
  const out = redactSensitive('erro PT50 0002 0123 1234 5678 9015 4 token fin_abc123def456 Bearer xyz.123 conta 123456789012');
  assert.doesNotMatch(out, /PT50|fin_abc|xyz\.123|123456789012/);
  assert.match(out, /\[redigido\]/);
});

test('SQLite WAL/FK/busy_timeout e EXPLAIN usa índices nas listagens', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-explain-'));
  const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const code = `
    import { initDatabase } from './src/db/database.js';
    const db = initDatabase();
    const account = db.prepare("INSERT INTO accounts (name, type) VALUES ('Sintética', 'BANK')").run().lastInsertRowid;
    const insert = db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, ?, ?, 'COMPRA LOJA', 'EXPENSE')");
    db.transaction(() => { for (let i = 0; i < 5000; i += 1) insert.run(account, '2026-01-' + String(1 + (i % 28)).padStart(2, '0'), -100 - i); })();
    const plan = (sql, ...args) => db.prepare('EXPLAIN QUERY PLAN ' + sql).all(...args).map((r) => r.detail).join(' | ');
    console.log(JSON.stringify({
      journal: db.pragma('journal_mode', { simple: true }),
      fk: db.pragma('foreign_keys', { simple: true }),
      busy: db.pragma('busy_timeout', { simple: true }),
      byAccountDate: plan('SELECT * FROM transactions WHERE account_id = ? ORDER BY date DESC, id DESC LIMIT 40', account),
      uncategorized: plan('SELECT * FROM transactions WHERE category_id IS NULL ORDER BY date DESC LIMIT 40')
    }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir, env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') }, encoding: 'utf-8', timeout: 60000
  });
  const result = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(result.journal, 'wal');
  assert.equal(result.fk, 1);
  assert.equal(result.busy, 5000);
  assert.match(result.byAccountDate, /USING INDEX/);
  assert.match(result.uncategorized, /USING INDEX/);
  fs.rmSync(dir, { recursive: true, force: true });
});
