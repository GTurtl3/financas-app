// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runScenario(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-delete-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') },
    encoding: 'utf-8'
  });
  return JSON.parse(out.trim().split('\n').at(-1));
}

test('apagar BD exige local, confirmação, backup verificado e âmbito', () => {
  const result = runScenario(`
    import fs from 'node:fs';
    import path from 'node:path';
    import { initDatabase, resolveDatabasePath } from './src/db/database.js';
    import { assertDesktopLocalRequest, deleteDatabase } from './src/services/databaseDeletionService.js';
    import { restoreBackup } from './src/services/backupService.js';
    import { createLocalAuth, ensureInstanceSecret } from './src/auth/localAuth.js';
    const dbPath = resolveDatabasePath();
    const dir = path.dirname(dbPath);
    ensureInstanceSecret(dbPath);
    const auth = createLocalAuth({ databasePath: dbPath });
    auth.setPin('123456', 15);
    let db = initDatabase();
    const account = db.prepare("INSERT INTO accounts (name, type) VALUES ('Conta Teste', 'BANK')").run().lastInsertRowid;
    db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, '2026-01-01', -100, 'Teste', 'EXPENSE')").run(account);
    fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'backups', 'old.sqlite.enc'), 'old');
    fs.writeFileSync(path.join(dir, 'auth-sessions.json'), '{"version":1,"sessions":[]}');
    const local = { headers: { host: 'localhost:3001', origin: 'http://localhost:3001' }, socket: { remoteAddress: '127.0.0.1' } };
    assertDesktopLocalRequest(local);
    let remoteRejected = false;
    try { assertDesktopLocalRequest({ headers: { host: 'pc.ts.net', 'x-forwarded-proto': 'https' } }); }
    catch { remoteRejected = true; }
    let wrongConfirmRejected = false;
    try { deleteDatabase({ confirm: 'NOPE' }, auth); } catch { wrongConfirmRejected = true; }
    const beforeWrong = db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n;
    let keysNeedPassphrase = false;
    try { deleteDatabase({ confirm: 'APAGAR', delete_keys: true }, auth); } catch { keysNeedPassphrase = true; }
    const deleted = deleteDatabase({
      confirm: 'DELETE', passphrase: 'passphrase-teste',
      delete_backups: true, delete_keys: true, delete_sessions: true
    }, auth);
    db = initDatabase();
    const seed = {
      accounts: db.prepare('SELECT COUNT(*) AS n FROM accounts').get().n,
      transactions: db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n
    };
    const backupPath = path.join(dir, 'backups', deleted.pre_delete_backup);
    const state = {
      backupExists: fs.existsSync(backupPath),
      oldBackupExists: fs.existsSync(path.join(dir, 'backups', 'old.sqlite.enc')),
      backupKeyExists: fs.existsSync(path.join(dir, 'backup.key')),
      pinSettingsExists: fs.existsSync(path.join(dir, 'auth-settings.json')),
      sessionsExists: fs.existsSync(path.join(dir, 'auth-sessions.json')),
      deletionLogExists: fs.existsSync(path.join(dir, 'database-deletions.log'))
    };
    await restoreBackup(fs.readFileSync(backupPath), 'passphrase-teste');
    db = initDatabase();
    const restored = db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n;
    console.log(JSON.stringify({ remoteRejected, wrongConfirmRejected, beforeWrong, keysNeedPassphrase, deleted, seed, state, restored }));
  `);
  assert.equal(result.remoteRejected, true);
  assert.equal(result.wrongConfirmRejected, true);
  assert.equal(result.beforeWrong, 1);
  assert.equal(result.keysNeedPassphrase, true);
  assert.equal(result.deleted.backup_verified, true);
  assert.equal(result.deleted.deleted_backups, 1);
  assert.ok(result.seed.accounts >= 1);
  assert.equal(result.seed.transactions, 0);
  assert.deepEqual(result.state, {
    backupExists: true,
    oldBackupExists: false,
    backupKeyExists: false,
    pinSettingsExists: false,
    sessionsExists: false,
    deletionLogExists: true
  });
  assert.equal(result.restored, 1);
});

test('apagar BD em Docker: bridge privada só em container-local-only, sem forwarded', async () => {
  const { assertDesktopLocalRequest } = await import('../src/services/databaseDeletionService.js');
  const docker = {
    headers: { host: 'localhost:3001', origin: 'http://localhost:3001' },
    socket: { remoteAddress: '172.17.0.1' }
  };
  // Sem a flag do contentor, socket não-loopback continua recusado.
  assert.throws(() => assertDesktopLocalRequest(docker, { containerLocalOnly: false }),
    (error) => error.status === 403 && error.code === 'DELETE_LOCAL_ONLY');
  // Com a flag (compose publica só 127.0.0.1 no host), bridge é aceite.
  assertDesktopLocalRequest(docker, { containerLocalOnly: true });
  // Tailscale/proxy injeta forwarded: recusado mesmo com a flag.
  assert.throws(() => assertDesktopLocalRequest(
    { ...docker, headers: { ...docker.headers, 'x-forwarded-proto': 'https' } },
    { containerLocalOnly: true }
  ), (error) => error.code === 'DELETE_LOCAL_ONLY');
  // IP público nunca é "local", mesmo com a flag.
  assert.throws(() => assertDesktopLocalRequest(
    { ...docker, socket: { remoteAddress: '203.0.113.9' } },
    { containerLocalOnly: true }
  ), (error) => error.code === 'DELETE_LOCAL_ONLY');
  // Origem nativa (telemóvel) recusada mesmo com a flag.
  assert.throws(() => assertDesktopLocalRequest(
    { headers: { host: 'localhost:3001', origin: 'capacitor://localhost' }, socket: { remoteAddress: '172.17.0.1' } },
    { containerLocalOnly: true }
  ), (error) => error.code === 'DELETE_LOCAL_ONLY');
});

test('apagar BD via HTTP: PIN sempre neste pedido, sem janela de 5 min', async (t) => {
  const { createApp } = await import('../src/app.js');
  const { ensureInstanceSecret, createBootstrapCode } = await import('../src/auth/localAuth.js');
  const { initDatabase, closeDatabase } = await import('../src/db/database.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-delete-http-'));
  const databasePath = path.join(dir, 'financas.sqlite');
  const secret = ensureInstanceSecret(databasePath);
  const previousDbPath = process.env.DB_PATH;
  process.env.DB_PATH = databasePath;
  initDatabase();
  let clock = Date.now();
  const app = createApp({ auth: { databasePath, secret, now: () => clock } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => {
    server.close();
    closeDatabase();
    if (previousDbPath === undefined) delete process.env.DB_PATH;
    else process.env.DB_PATH = previousDbPath;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const boot = await fetch(`${base}/auth/bootstrap?code=${encodeURIComponent(createBootstrapCode(secret))}`, { redirect: 'manual' });
  assert.equal(boot.status, 302);
  const cookie = (boot.headers.get('set-cookie') || '').split(';')[0];
  const post = (route, body = {}) => fetch(`${base}${route}`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  assert.equal((await post('/api/auth/pin', { pin: '123456', auto_lock_minutes: 0 })).status, 200);

  // Reautenticar agora NÃO dispensa o PIN ao apagar: sem PIN neste
  // pedido é recusado mesmo dentro da janela de 5 min.
  assert.equal((await post('/api/auth/reauthenticate', { pin: '123456' })).status, 200);
  const noPin = await post('/api/security/delete-database', { confirm: 'APAGAR' });
  assert.equal(noPin.status, 401);
  assert.equal((await noPin.json()).code, 'PIN_INVALID');

  // PIN errado também não apaga.
  const wrongPin = await post('/api/security/delete-database', { confirm: 'APAGAR', pin: '999999' });
  assert.equal(wrongPin.status, 401);
  assert.equal((await wrongPin.json()).code, 'PIN_INVALID');

  // PIN certo neste pedido: apaga e devolve o backup verificado.
  const deleted = await post('/api/security/delete-database', { confirm: 'APAGAR', pin: '123456' });
  assert.equal(deleted.status, 200);
  const result = await deleted.json();
  assert.equal(result.backup_verified, true);
  assert.ok(fs.existsSync(path.join(dir, 'backups', result.pre_delete_backup)));
});
