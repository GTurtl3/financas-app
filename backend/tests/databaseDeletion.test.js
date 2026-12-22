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
