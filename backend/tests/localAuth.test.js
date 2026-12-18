// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { ensureInstanceSecret, createBootstrapCode } from '../src/auth/localAuth.js';
import { assertSafeBindConfiguration } from '../src/middleware/localAccessGuard.js';

// Helper Methods
async function startApp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-auth-'));
  const databasePath = path.join(dir, 'financas.sqlite');
  const secret = ensureInstanceSecret(databasePath);
  const app = createApp({ auth: { databasePath, secret } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { base: `http://127.0.0.1:${server.address().port}`, secret, dir, app };
}
function cookieFrom(response) {
  const raw = response.headers.get('set-cookie') || '';
  return raw.split(';')[0];
}

// Main Logic
test('API exige sessão mesmo em loopback; bootstrap válido uma vez', async (t) => {
  const { base, secret, dir } = await startApp(t);
  assert.equal(fs.statSync(path.join(dir, 'instance.secret')).mode & 0o777, 0o600);
  const denied = await fetch(`${base}/api/modules`);
  assert.equal(denied.status, 401);

  const code = createBootstrapCode(secret);
  const boot = await fetch(`${base}/auth/bootstrap?code=${encodeURIComponent(code)}`, { redirect: 'manual' });
  assert.equal(boot.status, 302);
  const cookie = cookieFrom(boot);
  assert.match(boot.headers.get('set-cookie'), /HttpOnly/);
  assert.match(boot.headers.get('set-cookie'), /SameSite=Strict/);
  const ok = await fetch(`${base}/api/modules`, { headers: { cookie } });
  assert.equal(ok.status, 200);
  const reuse = await fetch(`${base}/auth/bootstrap?code=${encodeURIComponent(code)}`, { redirect: 'manual' });
  assert.equal(reuse.status, 401);
  const expired = createBootstrapCode(secret, Date.now() - 10 * 60 * 1000);
  const expiredRes = await fetch(`${base}/auth/bootstrap?code=${encodeURIComponent(expired)}`, { redirect: 'manual' });
  assert.equal(expiredRes.status, 401);
});

test('emparelhamento, revogação e PIN', async (t) => {
  const { base, secret } = await startApp(t);
  const boot = await fetch(`${base}/auth/bootstrap?code=${encodeURIComponent(createBootstrapCode(secret))}`, { redirect: 'manual' });
  const cookie = cookieFrom(boot);
  const pairing = await (await fetch(`${base}/api/auth/pairing-code`, {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{}'
  })).json();
  const pair = await fetch(`${base}/api/auth/pair`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: pairing.code })
  });
  assert.equal(pair.status, 200);
  const phoneCookie = cookieFrom(pair);
  const reuse = await fetch(`${base}/api/auth/pair`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: pairing.code })
  });
  assert.equal(reuse.status, 401);

  const sessions = (await (await fetch(`${base}/api/auth/sessions`, { headers: { cookie } })).json()).sessions;
  assert.equal(sessions.length, 2);
  const phone = sessions.find((s) => !s.current);
  await fetch(`${base}/api/auth/sessions/${phone.id}`, { method: 'DELETE', headers: { cookie } });
  assert.equal((await fetch(`${base}/api/modules`, { headers: { cookie: phoneCookie } })).status, 401);

  await fetch(`${base}/api/auth/pin`, {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ pin: '1234', auto_lock_minutes: 15 })
  });
  await fetch(`${base}/api/auth/lock`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{}' });
  assert.equal((await fetch(`${base}/api/modules`, { headers: { cookie } })).status, 423);
  const wrong = await fetch(`${base}/api/auth/unlock`, {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ pin: '9999' })
  });
  assert.equal(wrong.status, 401);
  const unlock = await fetch(`${base}/api/auth/unlock`, {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ pin: '1234' })
  });
  assert.equal(unlock.status, 200);
  assert.equal((await fetch(`${base}/api/modules`, { headers: { cookie } })).status, 200);
});

test('cookie Secure atrás de TLS (Tailscale) e AUTH_DISABLED fail-closed', async (t) => {
  process.env.ALLOWED_HOSTS = 'pc.exemplo.ts.net';
  t.after(() => { delete process.env.ALLOWED_HOSTS; });
  const { base, secret } = await startApp(t);
  const boot = await fetch(`${base}/auth/bootstrap?code=${encodeURIComponent(createBootstrapCode(secret))}`, {
    redirect: 'manual',
    headers: { host: 'pc.exemplo.ts.net', 'x-forwarded-proto': 'https' }
  });
  assert.equal(boot.status, 302);
  assert.match(boot.headers.get('set-cookie'), /Secure/);
  assert.throws(() => assertSafeBindConfiguration('0.0.0.0', 'x'.repeat(16), { authDisabled: true }));
  assert.doesNotThrow(() => assertSafeBindConfiguration('127.0.0.1', '', { authDisabled: true }));
});
