// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createApp } from '../src/app.js';
import { ensureInstanceSecret, createBootstrapCode } from '../src/auth/localAuth.js';
import { createIdempotency } from '../src/middleware/idempotency.js';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Helper Methods
async function startApp(t, authOptions = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-reauth-'));
  const databasePath = path.join(dir, 'financas.sqlite');
  const secret = ensureInstanceSecret(databasePath);
  const previousDbPath = process.env.DB_PATH;
  process.env.DB_PATH = databasePath;
  const app = createApp({ auth: { databasePath, secret, ...authOptions } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => {
    server.close();
    if (previousDbPath === undefined) delete process.env.DB_PATH;
    else process.env.DB_PATH = previousDbPath;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { base: `http://127.0.0.1:${server.address().port}`, secret, dir };
}
function cookieFrom(response) {
  return (response.headers.get('set-cookie') || '').split(';')[0];
}
async function bootstrap(base, secret) {
  const boot = await fetch(`${base}/auth/bootstrap?code=${encodeURIComponent(createBootstrapCode(secret))}`, { redirect: 'manual' });
  assert.equal(boot.status, 302);
  return cookieFrom(boot);
}
function post(base, route, cookie, body = {}) {
  return fetch(`${base}${route}`, {
    method: 'POST',
    headers: { ...(cookie ? { cookie } : {}), 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
}

// Main Logic
test('step-up: janela 5 min, PIN_NOT_SET, reauthenticate e PIN', async (t) => {
  let clock = Date.now();
  const { base, secret } = await startApp(t, { now: () => clock });
  const cookie = await bootstrap(base, secret);

  // Bootstrap é prova de presença: pairing-code passa sem PIN.
  assert.equal((await post(base, '/api/auth/pairing-code', cookie)).status, 200);
  const status = await (await fetch(`${base}/api/auth/status`, { headers: { cookie } })).json();
  assert.ok(status.reauthenticated_until);

  // Passados 5 min sem PIN definido: PIN_NOT_SET nas operações sensíveis.
  clock += 6 * 60 * 1000;
  const noPin = await post(base, '/api/auth/pairing-code', cookie);
  assert.equal(noPin.status, 403);
  assert.equal((await noPin.json()).code, 'PIN_NOT_SET');
  const backupNoPin = await fetch(`${base}/api/backup/download`, { headers: { cookie } });
  assert.equal(backupNoPin.status, 403);
  assert.equal((await backupNoPin.json()).code, 'PIN_NOT_SET');
  const vaultNoPin = await post(base, '/api/vault/prepare', cookie);
  assert.equal(vaultNoPin.status, 403);
  assert.equal((await vaultNoPin.json()).code, 'PIN_NOT_SET');
  // Status/lock/unlock do Cofre não são step-up.
  assert.equal((await fetch(`${base}/api/vault/status`, { headers: { cookie } })).status, 200);
  assert.equal((await post(base, '/api/vault/lock', cookie)).status, 200);
  assert.notEqual((await post(base, '/api/vault/unlock', cookie, { passphrase: 'x'.repeat(12) })).status, 403);

  // Criar o primeiro PIN é permitido e renova a janela.
  assert.equal((await post(base, '/api/auth/pin', cookie, { pin: '1234', auto_lock_minutes: 0 })).status, 200);
  assert.equal((await post(base, '/api/auth/pairing-code', cookie)).status, 200);

  // Janela expira outra vez: agora REAUTH_REQUIRED.
  clock += 6 * 60 * 1000;
  const stale = await post(base, '/api/auth/pairing-code', cookie);
  assert.equal(stale.status, 403);
  assert.equal((await stale.json()).code, 'REAUTH_REQUIRED');
  const staleDeletePin = await fetch(`${base}/api/auth/pin`, { method: 'DELETE', headers: { cookie } });
  assert.equal(staleDeletePin.status, 403);
  assert.equal((await staleDeletePin.json()).code, 'REAUTH_REQUIRED');

  // PIN errado não renova; PIN certo renova por 5 min.
  assert.equal((await post(base, '/api/auth/reauthenticate', cookie, { pin: '9999' })).status, 401);
  assert.equal((await post(base, '/api/auth/pairing-code', cookie)).status, 403);
  const reauth = await post(base, '/api/auth/reauthenticate', cookie, { pin: '1234' });
  assert.equal(reauth.status, 200);
  assert.equal((await reauth.json()).valid_for_seconds, 300);
  assert.equal((await post(base, '/api/auth/pairing-code', cookie)).status, 200);
  assert.equal((await fetch(`${base}/api/auth/pin`, { method: 'DELETE', headers: { cookie } })).status, 200);

  // Sem PIN outra vez, reauthenticate diz PIN_NOT_SET.
  const reauthNoPin = await post(base, '/api/auth/reauthenticate', cookie, { pin: '1234' });
  assert.equal(reauthNoPin.status, 403);
  assert.equal((await reauthNoPin.json()).code, 'PIN_NOT_SET');
});

test('step-up: pairing nasce reautenticado; unlock renova a janela', async (t) => {
  let clock = Date.now();
  const { base, secret } = await startApp(t, { now: () => clock });
  const cookie = await bootstrap(base, secret);
  await post(base, '/api/auth/pin', cookie, { pin: '1234', auto_lock_minutes: 0 });
  const pairing = await (await post(base, '/api/auth/pairing-code', cookie)).json();
  clock += 6 * 60 * 1000; // pairing code já expirou (2 min); gerar outro exige reauth
  assert.equal((await post(base, '/api/auth/pairing-code', cookie)).status, 403);
  await post(base, '/api/auth/reauthenticate', cookie, { pin: '1234' });
  const pairing2 = await (await post(base, '/api/auth/pairing-code', cookie)).json();
  assert.ok(pairing.code && pairing2.code);
  const pair = await post(base, '/api/auth/pair', null, { code: pairing2.code });
  assert.equal(pair.status, 200);
  const phoneCookie = cookieFrom(pair);
  // Sessão emparelhada nasce dentro da janela.
  assert.equal((await post(base, '/api/auth/pairing-code', phoneCookie)).status, 200);

  // Lock + unlock com PIN renova a janela mesmo passados 6 min.
  clock += 6 * 60 * 1000;
  await post(base, '/api/auth/lock', phoneCookie);
  assert.equal((await post(base, '/api/auth/unlock', phoneCookie, { pin: '1234' })).status, 200);
  assert.equal((await post(base, '/api/auth/pairing-code', phoneCookie)).status, 200);
});

test('API token de máquina não contorna step-up; AUTH_DISABLED isenta', async (t) => {
  const token = 'token-maquina-de-teste-123';
  const { base } = await startApp(t, { apiToken: token });
  const headers = { 'x-api-token': token, 'content-type': 'application/json' };
  // API normal continua acessível à máquina.
  assert.equal((await fetch(`${base}/api/modules`, { headers })).status, 200);
  // Operações humanas sensíveis: recusadas mesmo com token válido.
  const runNow = await fetch(`${base}/api/backup/run-now`, { method: 'POST', headers, body: '{}' });
  assert.equal(runNow.status, 403);
  assert.equal((await runNow.json()).code, 'REAUTH_REQUIRED');
  assert.equal((await fetch(`${base}/api/auth/pairing-code`, { method: 'POST', headers, body: '{}' })).status, 401);
  assert.equal((await fetch(`${base}/api/vault/prepare`, { method: 'POST', headers, body: '{}' })).status, 401);

  const disabled = await startApp(t, { disabled: true });
  assert.equal((await post(disabled.base, '/api/auth/pairing-code', null)).status, 200);
  assert.equal((await post(disabled.base, '/api/vault/prepare', null)).status, 200);
});

test('idempotência: replay, concorrência 409, chave reutilizada, erro não cacheia', async (t) => {
  const idempotency = createIdempotency();
  const app = express();
  app.use(express.json());
  let executions = 0;
  let releaseSlow;
  app.post('/op', idempotency.middleware('test.op'), async (req, res) => {
    executions += 1;
    if (req.body.slow) await new Promise((resolve) => { releaseSlow = resolve; });
    if (req.body.fail) return res.status(400).json({ error: 'falhou' });
    return res.status(201).json({ executions, value: req.body.value || null });
  });
  app.post('/other', idempotency.middleware('test.other'), (req, res) => res.json({ ok: true }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (route, key, body) => fetch(`${base}${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) },
    body: JSON.stringify(body)
  });

  const first = await call('/op', 'key-1', { value: 'a' });
  assert.equal(first.status, 201);
  const replay = await call('/op', 'key-1', { value: 'a' });
  assert.equal(replay.status, 201);
  assert.equal(replay.headers.get('idempotency-replayed'), 'true');
  assert.deepEqual(await replay.json(), { executions: 1, value: 'a' });
  assert.equal(executions, 1);

  // Mesma chave, conteúdo diferente: 409 sem executar.
  const reused = await call('/op', 'key-1', { value: 'b' });
  assert.equal(reused.status, 409);
  assert.equal((await reused.json()).code, 'IDEMPOTENCY_KEY_REUSED');
  assert.equal(executions, 1);

  // Erro não fica em cache: repetir a chave reexecuta.
  assert.equal((await call('/op', 'key-2', { fail: true })).status, 400);
  assert.equal((await call('/op', 'key-2', { value: 'c' })).status, 201);

  // Chave inválida: 400.
  assert.equal((await call('/op', 'chave com espaços', {})).status, 400);

  // Concorrência: mesma chave, outra chave e outra operação — tudo 409.
  const slow = call('/op', 'key-3', { slow: true });
  await new Promise((resolve) => setTimeout(resolve, 50));
  const sameKey = await call('/op', 'key-3', { slow: true });
  assert.equal(sameKey.status, 409);
  assert.equal((await sameKey.json()).code, 'IDEMPOTENCY_IN_PROGRESS');
  const otherKey = await call('/op', 'key-4', {});
  assert.equal(otherKey.status, 409);
  assert.equal((await otherKey.json()).code, 'OPERATION_IN_PROGRESS');
  const noKey = await call('/other', null, {});
  assert.equal(noKey.status, 409);
  releaseSlow();
  assert.equal((await slow).status, 201);
  // Mutex libertado: operação seguinte passa.
  assert.equal((await call('/other', null, {})).status, 200);
});

test('integração: import/restore/vault com Idempotency-Key fazem replay', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-idem-http-'));
  const code = `
    import { initDatabase, getDatabase } from './src/db/database.js';
    import { createApp } from './src/app.js';
    import { createAccount } from './src/services/accountService.js';
    initDatabase();
    const account = createAccount({ name: 'Banco Exemplo', type: 'CARD', parser_type: 'GENERIC', currency: 'EUR' });
    const server = createApp().listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const csv = ['Data;Historico;Valor;Saldo','02/01/2026;COMPRA EXEMPLO;-10,50;989,50','03/01/2026;SALARIO EXEMPLO;1000,00;1989,50'].join('\\n');
    const upload = async (key) => {
      const form = new FormData();
      form.append('account_id', String(account.id));
      form.append('file', new Blob([csv], { type: 'text/csv' }), 'extrato.csv');
      const res = await fetch(base + '/api/imports/upload', {
        method: 'POST', headers: { 'idempotency-key': key }, body: form
      });
      return { status: res.status, replayed: res.headers.get('idempotency-replayed'), body: await res.json() };
    };
    const first = await upload('import-key-1');
    const second = await upload('import-key-1');
    const txCount = getDatabase().prepare('SELECT COUNT(*) AS n FROM transactions').get().n;

    const download = await fetch(base + '/api/backup/download', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const backupBuffer = Buffer.from(await download.arrayBuffer());
    const restore = async (key) => {
      const form = new FormData();
      form.append('confirm', 'RESTAURAR');
      form.append('file', new Blob([backupBuffer]), 'backup.sqlite.enc');
      const res = await fetch(base + '/api/backup/restore', {
        method: 'POST', headers: { 'idempotency-key': key }, body: form
      });
      return { status: res.status, replayed: res.headers.get('idempotency-replayed'), body: await res.json().catch(() => ({})) };
    };
    const restoreFirst = await restore('restore-key-1');
    const restoreSecond = await restore('restore-key-1');

    const postJson = async (route, body, key) => {
      const res = await fetch(base + route, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) },
        body: JSON.stringify(body)
      });
      return { status: res.status, replayed: res.headers.get('idempotency-replayed'), body: await res.json().catch(() => ({})) };
    };
    const prep = await postJson('/api/vault/prepare', {});
    const enableBody = {
      pending_id: prep.body.pending_id, passphrase: 'passphrase-longa-1',
      passphrase_confirm: 'passphrase-longa-1', recovery_key: prep.body.recovery_key,
      confirm: 'ATIVAR COFRE'
    };
    const enableFirst = await postJson('/api/vault/enable', enableBody, 'vault-key-1');
    const enableSecond = await postJson('/api/vault/enable', enableBody, 'vault-key-1');
    server.close();
    console.log(JSON.stringify({
      firstStatus: first.status, firstImported: first.body.importedCount,
      secondStatus: second.status, secondReplayed: second.replayed,
      secondImported: second.body.importedCount, txCount,
      downloadStatus: download.status,
      restoreFirstStatus: restoreFirst.status, restoreSecondStatus: restoreSecond.status,
      restoreSecondReplayed: restoreSecond.replayed,
      enableFirstStatus: enableFirst.status, enableSecondStatus: enableSecond.status,
      enableSecondReplayed: enableSecond.replayed
    }));
  `;
  try {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: backendDir,
      env: { ...process.env, DB_PATH: path.join(dir, 'financas.sqlite'), AUTH_DISABLED: '1' },
      encoding: 'utf-8'
    });
    const r = JSON.parse(out.trim().split('\n').at(-1));
    assert.equal(r.firstStatus, 201);
    assert.equal(r.firstImported, 2);
    assert.equal(r.secondStatus, 201);
    assert.equal(r.secondReplayed, 'true');
    assert.equal(r.secondImported, 2);
    assert.equal(r.txCount, 2);
    assert.equal(r.downloadStatus, 200);
    assert.equal(r.restoreFirstStatus, 200);
    assert.equal(r.restoreSecondStatus, 200);
    assert.equal(r.restoreSecondReplayed, 'true');
    assert.equal(r.enableFirstStatus, 200);
    assert.equal(r.enableSecondStatus, 200);
    assert.equal(r.enableSecondReplayed, 'true');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
