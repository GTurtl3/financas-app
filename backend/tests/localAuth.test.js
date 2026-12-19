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
async function startApp(t, authOptions = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-auth-'));
  const databasePath = path.join(dir, 'financas.sqlite');
  const secret = ensureInstanceSecret(databasePath);
  const app = createApp({ auth: { databasePath, secret, ...authOptions } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { base: `http://127.0.0.1:${server.address().port}`, secret, dir, app };
}
// Modos POSIX só são fiáveis fora do Windows (ACL via icacls no launcher).
function assertPrivateMode(file) {
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  }
}
function cookieFrom(response) {
  const raw = response.headers.get('set-cookie') || '';
  return raw.split(';')[0];
}

// Main Logic
test('API exige sessão mesmo em loopback; bootstrap válido uma vez', async (t) => {
  const { base, secret, dir } = await startApp(t);
  assertPrivateMode(path.join(dir, 'instance.secret'));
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

test('auto-lock: status bloqueia após inatividade e minutos mudam sem reescrever PIN', async (t) => {
  let clock = Date.now();
  const { base, secret } = await startApp(t, { now: () => clock });
  const boot = await fetch(`${base}/auth/bootstrap?code=${encodeURIComponent(createBootstrapCode(secret, clock))}`, { redirect: 'manual' });
  const cookie = cookieFrom(boot);
  const post = (pathName, body, ck = cookie) => fetch(`${base}${pathName}`, {
    method: 'POST', headers: { cookie: ck, 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  const status = async (ck = cookie) => (await fetch(`${base}/api/auth/status`, { headers: { cookie: ck } })).json();

  assert.equal((await post('/api/auth/pin', { pin: '1234', auto_lock_minutes: 2 })).status, 200);
  assert.deepEqual(
    (({ pin_set, auto_lock_minutes, locked }) => ({ pin_set, auto_lock_minutes, locked }))(await status()),
    { pin_set: true, auto_lock_minutes: 2, locked: false }
  );

  // Sem nenhum outro pedido: o próprio status tem de refletir o bloqueio.
  clock += 3 * 60 * 1000;
  assert.equal((await status()).locked, true);
  const blocked = await fetch(`${base}/api/modules`, { headers: { cookie } });
  assert.equal(blocked.status, 423);
  assert.equal((await blocked.json()).code, 'SESSION_LOCKED');

  assert.equal((await post('/api/auth/unlock', { pin: '1234' })).status, 200);
  // Mudar só os minutos: PIN vazio mantém o PIN atual.
  assert.equal((await post('/api/auth/pin', { pin: '', auto_lock_minutes: 30 })).status, 200);
  assert.equal((await status()).auto_lock_minutes, 30);
  await post('/api/auth/lock', {});
  assert.equal((await post('/api/auth/unlock', { pin: '1234' })).status, 200);

  // Remover o PIN noutra sessão desbloqueia sessões presas.
  await post('/api/auth/lock', {});
  const boot2 = await fetch(`${base}/auth/bootstrap?code=${encodeURIComponent(createBootstrapCode(secret, clock))}`, { redirect: 'manual' });
  const cookie2 = cookieFrom(boot2);
  assert.equal((await fetch(`${base}/api/auth/pin`, { method: 'DELETE', headers: { cookie: cookie2 } })).status, 200);
  const after = await status();
  assert.equal(after.pin_set, false);
  assert.equal(after.locked, false);
});

test('PIN: hash scrypt forte, upgrade de hash antigo e status fora do rate-limit', async (t) => {
  const { base, secret, dir } = await startApp(t);
  const boot = await fetch(`${base}/auth/bootstrap?code=${encodeURIComponent(createBootstrapCode(secret))}`, { redirect: 'manual' });
  const cookie = cookieFrom(boot);
  await fetch(`${base}/api/auth/pin`, {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ pin: '123456', auto_lock_minutes: 2 })
  });
  const settings = JSON.parse(fs.readFileSync(path.join(dir, 'auth-settings.json'), 'utf-8'));
  assert.equal(settings.pinScrypt.N, 32768);
  assertPrivateMode(path.join(dir, 'auth-settings.json'));
  // Polling do frontend (30s) não pode bater no limite de 20/15min.
  for (let i = 0; i < 25; i += 1) {
    assert.equal((await fetch(`${base}/api/auth/status`, { headers: { cookie } })).status, 200);
  }
});

test('PIN antigo (scrypt default) continua válido e é atualizado', async (t) => {
  const crypto = await import('node:crypto');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-pin-legacy-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const databasePath = path.join(dir, 'financas.sqlite');
  const salt = crypto.randomBytes(16);
  fs.writeFileSync(path.join(dir, 'auth-settings.json'), JSON.stringify({
    pinSalt: salt.toString('base64'),
    pinHash: crypto.scryptSync('4321', salt, 32).toString('base64'),
    autoLockMinutes: 2
  }));
  const { createLocalAuth } = await import('../src/auth/localAuth.js');
  const auth = createLocalAuth({ databasePath });
  assert.equal(auth.verifyPin('0000'), false);
  assert.equal(auth.verifyPin('4321'), true);
  const upgraded = JSON.parse(fs.readFileSync(path.join(dir, 'auth-settings.json'), 'utf-8'));
  assert.equal(upgraded.pinScrypt.N, 32768);
  assert.equal(auth.verifyPin('4321'), true);
});

test('sessão persiste após restart: hash em disco, PIN bloqueia, reauth não persiste, revogação persiste', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-sessions-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const databasePath = path.join(dir, 'financas.sqlite');
  const secret = ensureInstanceSecret(databasePath);
  async function start() {
    const app = createApp({ auth: { databasePath, secret } });
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    return { server, base: `http://127.0.0.1:${server.address().port}` };
  }
  const close = (server) => new Promise((resolve) => server.close(resolve));

  let { server, base } = await start();
  const boot = await fetch(`${base}/auth/bootstrap?code=${encodeURIComponent(createBootstrapCode(secret))}`, { redirect: 'manual' });
  const cookie = cookieFrom(boot);
  const token = decodeURIComponent(cookie.split('=')[1]);
  const sessionsFile = path.join(dir, 'auth-sessions.json');
  const stored = fs.readFileSync(sessionsFile, 'utf-8');
  assertPrivateMode(sessionsFile);
  assert.ok(!stored.includes(token), 'token em claro nunca vai para disco');
  assert.match(stored, /"tokenHash": ?"[a-f0-9]{64}"/);
  const post = (route, body = {}) => fetch(`${base}${route}`, {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  assert.equal((await post('/api/auth/pin', { pin: '123456', auto_lock_minutes: 2 })).status, 200);
  assert.equal((await post('/api/auth/lock')).status, 200);
  await close(server);

  // Restart com sessão bloqueada: continua autenticada mas bloqueada por PIN.
  ({ server, base } = await start());
  const status = await (await fetch(`${base}/api/auth/status`, { headers: { cookie } })).json();
  assert.deepEqual(
    { authenticated: status.authenticated, locked: status.locked },
    { authenticated: true, locked: true }
  );
  assert.equal((await fetch(`${base}/api/modules`, { headers: { cookie } })).status, 423);
  assert.equal((await post('/api/auth/unlock', { pin: '123456' })).status, 200);
  assert.equal((await fetch(`${base}/api/modules`, { headers: { cookie } })).status, 200);
  await close(server);

  // Restart desbloqueado: sessão válida, mas step-up exige PIN outra vez.
  ({ server, base } = await start());
  assert.equal((await fetch(`${base}/api/modules`, { headers: { cookie } })).status, 200);
  const sensitive = await post('/api/auth/pairing-code');
  assert.equal(sensitive.status, 403);
  assert.equal((await sensitive.json()).code, 'REAUTH_REQUIRED');
  assert.equal((await post('/api/auth/reauthenticate', { pin: '123456' })).status, 200);
  const sessions = (await (await fetch(`${base}/api/auth/sessions`, { headers: { cookie } })).json()).sessions;
  assert.equal(sessions.length, 1);
  assert.ok(sessions[0].expires_at);
  assert.equal((await fetch(`${base}/api/auth/sessions/${sessions[0].id}`, {
    method: 'DELETE', headers: { cookie }
  })).status, 200);
  await close(server);

  // Revogação sobrevive ao restart.
  ({ server, base } = await start());
  assert.equal((await fetch(`${base}/api/modules`, { headers: { cookie } })).status, 401);
  await close(server);

  // Expirada e corrompida: fail-closed sem rebentar o arranque.
  const boot2app = await start();
  server = boot2app.server; base = boot2app.base;
  const boot2 = await fetch(`${base}/auth/bootstrap?code=${encodeURIComponent(createBootstrapCode(secret))}`, { redirect: 'manual' });
  const cookie2 = cookieFrom(boot2);
  await close(server);
  const parsed = JSON.parse(fs.readFileSync(sessionsFile, 'utf-8'));
  parsed.sessions[0].expiresAt = Date.now() - 1000;
  fs.writeFileSync(sessionsFile, JSON.stringify(parsed));
  ({ server, base } = await start());
  assert.equal((await fetch(`${base}/api/modules`, { headers: { cookie: cookie2 } })).status, 401);
  await close(server);
  fs.writeFileSync(sessionsFile, '{corrompido');
  ({ server, base } = await start());
  assert.equal((await fetch(`${base}/api/modules`, { headers: { cookie: cookie2 } })).status, 401);
  assert.equal((await fetch(`${base}/api/health`)).status, 200);
  await close(server);
});
