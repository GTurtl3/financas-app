// P2: exports CSV não encriptados exigem sessão reautenticada (PIN).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { ensureInstanceSecret, createBootstrapCode } from '../src/auth/localAuth.js';
import { requiredScope } from '../src/docs/openapi.js';
import { closeDatabase } from '../src/db/database.js';

test('exports CSV: PIN_NOT_SET sem PIN, REAUTH_REQUIRED stale, 200 após reauth', async (t) => {
  let clock = Date.now();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-p2-exports-'));
  const databasePath = path.join(dir, 'financas.sqlite');
  const secret = ensureInstanceSecret(databasePath);
  const previousDbPath = process.env.DB_PATH;
  process.env.DB_PATH = databasePath;
  const app = createApp({ auth: { databasePath, secret, now: () => clock } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    // Windows: fechar sockets keep-alive antes de apagar a BD temporária,
    // senão o rmSync pode falhar com EBUSY/EPERM.
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    closeDatabase();
    if (previousDbPath === undefined) delete process.env.DB_PATH;
    else process.env.DB_PATH = previousDbPath;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const boot = await fetch(`${base}/auth/bootstrap?code=${encodeURIComponent(createBootstrapCode(secret))}`, { redirect: 'manual' });
  const cookie = (boot.headers.get('set-cookie') || '').split(';')[0];
  const get = (route) => fetch(`${base}${route}`, { headers: { cookie } });
  const post = (route, body = {}) => fetch(`${base}${route}`, {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  const routes = ['/api/v1/reports/export.csv?year=2026', '/api/v1/insights/annual.csv?year=2026'];

  clock += 6 * 60 * 1000;
  for (const route of routes) {
    const res = await get(route);
    assert.equal(res.status, 403, route);
    assert.equal((await res.json()).code, 'PIN_NOT_SET', route);
  }
  assert.equal((await post('/api/auth/pin', { pin: '1234', auto_lock_minutes: 0 })).status, 200);
  clock += 6 * 60 * 1000;
  for (const route of routes) {
    const res = await get(route);
    assert.equal(res.status, 403, route);
    assert.equal((await res.json()).code, 'REAUTH_REQUIRED', route);
  }
  assert.equal((await post('/api/auth/reauthenticate', { pin: '1234' })).status, 200);
  for (const route of routes) {
    const res = await get(route);
    assert.equal(res.status, 200, route);
    assert.match(res.headers.get('content-type'), /text\/csv/);
    await res.text();
  }
  assert.equal(requiredScope('get', '/reports/export.csv'), 'session');
  assert.equal(requiredScope('get', '/insights/annual.csv'), 'session');
});
