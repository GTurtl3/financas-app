// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { ensureInstanceSecret, createBootstrapCode } from '../src/auth/localAuth.js';

const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const { shouldSendActivity } = await import('../../frontend/src/utils/activityHeartbeat.js');

// Main Logic
test('heartbeat: só envia com atividade real nova, visível e desbloqueado', () => {
  const base = { lastActivityAt: 1000, lastSentAt: 0, now: 31000, visible: true, authenticated: true, locked: false };
  assert.equal(shouldSendActivity(base), true);
  assert.equal(shouldSendActivity({ ...base, lastActivityAt: 0 }), false);
  assert.equal(shouldSendActivity({ ...base, lastSentAt: 2000 }), false);
  assert.equal(shouldSendActivity({ ...base, visible: false }), false);
  assert.equal(shouldSendActivity({ ...base, locked: true }), false);
  assert.equal(shouldSendActivity({ ...base, authenticated: false }), false);
});

test('frontend regista atividade real e envia heartbeat antes do status', () => {
  const app = read('frontend/src/App.vue');
  assert.match(app, /addEventListener\(event, onUserActivity/);
  for (const event of ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel']) {
    assert.match(app, new RegExp(`'${event}'`));
  }
  assert.match(app, /authService\.activity\(\)/);
  assert.match(read('frontend/src/services/authService.js'), /activity: \(\) => apiClient\.post\('\/auth\/activity'/);
});

test('auto-lock reseta com atividade, mas bloqueia sem ela', async (t) => {
  let clock = Date.now();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-activity-'));
  const databasePath = path.join(dir, 'financas.sqlite');
  const secret = ensureInstanceSecret(databasePath);
  const app = createApp({ auth: { databasePath, secret, now: () => clock } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const boot = await fetch(`${base}/auth/bootstrap?code=${encodeURIComponent(createBootstrapCode(secret, clock))}`, { redirect: 'manual' });
  const cookie = (boot.headers.get('set-cookie') || '').split(';')[0];
  const post = (route, body = {}) => fetch(`${base}${route}`, {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  const locked = async () => (await (await fetch(`${base}/api/auth/status`, { headers: { cookie } })).json()).locked;

  assert.equal((await post('/api/auth/pin', { pin: '1234', auto_lock_minutes: 2 })).status, 200);
  // Uso ativo sem outros pedidos à API: heartbeat aos 90s reseta o relógio.
  clock += 90 * 1000;
  assert.equal((await post('/api/auth/activity')).status, 200);
  clock += 90 * 1000;
  assert.equal(await locked(), false);
  // Sem atividade nova, bloqueia após o limite.
  clock += 3 * 60 * 1000;
  assert.equal(await locked(), true);
  // Heartbeat não desbloqueia uma sessão já bloqueada.
  assert.equal((await post('/api/auth/activity')).status, 423);
});

test('Sistema: tempo de auto-lock visível, incluindo nunca', () => {
  const panel = read('frontend/src/components/maintenance/SystemBackupPanel.vue');
  assert.match(panel, /Bloqueio automático/);
  assert.match(panel, /Nunca/);
  assert.match(panel, /saveAutoLock/);
  assert.match(panel, /Guardar tempo de bloqueio/);
});
