// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { ensureInstanceSecret, createBootstrapCode } from '../src/auth/localAuth.js';
import { isAllowedOrigin } from '../src/middleware/localAccessGuard.js';

// Helper Methods
async function startApp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-native-'));
  const databasePath = path.join(dir, 'financas.sqlite');
  const secret = ensureInstanceSecret(databasePath);
  const server = createApp({ auth: { databasePath, secret } }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { base: `http://127.0.0.1:${server.address().port}`, secret };
}

// Main Logic
test('shells nativas: origens fixas, pairing devolve token só a cliente nativo', async (t) => {
  assert.equal(isAllowedOrigin('https://localhost', []), true);
  assert.equal(isAllowedOrigin('capacitor://localhost', []), true);
  assert.equal(isAllowedOrigin('https://evil.example', []), false);

  const { base, secret } = await startApp(t);
  const boot = await fetch(`${base}/auth/bootstrap?code=${encodeURIComponent(createBootstrapCode(secret))}`, { redirect: 'manual' });
  const cookie = (boot.headers.get('set-cookie') || '').split(';')[0];
  const pairing = await (await fetch(`${base}/api/auth/pairing-code`, {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{}'
  })).json();
  const pair = await fetch(`${base}/api/auth/pair`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json', origin: 'https://localhost',
      'x-financas-client': 'native', 'sec-fetch-site': 'cross-site'
    },
    body: JSON.stringify({ code: pairing.code })
  });
  assert.equal(pair.status, 200);
  const { session_token: token } = await pair.json();
  assert.ok(token);
  const ok = await fetch(`${base}/api/modules`, {
    headers: { origin: 'https://localhost', 'x-financas-client': 'native', 'x-session-token': token, 'sec-fetch-site': 'cross-site' }
  });
  assert.equal(ok.status, 200);
  const denied = await fetch(`${base}/api/modules`, {
    headers: { origin: 'https://evil.example', 'x-session-token': token }
  });
  assert.equal(denied.status, 403);
});

test('configuração Tauri/Capacitor reutiliza frontend/dist', () => {
  const root = path.join(process.cwd(), '..');
  const tauri = JSON.parse(fs.readFileSync(path.join(root, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8'));
  assert.equal(tauri.build.frontendDist, '../../../frontend/dist');
  // Nome do bundle tem de ser ASCII (rpm rejeita 'finanças-pessoais').
  assert.match(tauri.productName, /^[A-Za-z0-9._+-]+$/);
  const capacitor = fs.readFileSync(path.join(root, 'apps/mobile/capacitor.config.json'), 'utf8');
  assert.match(capacitor, /"webDir": "..\/..\/frontend\/dist"/);
  assert.match(capacitor, /"cleartext": false/);
});
