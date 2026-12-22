// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createVault,
  decodeRecoveryKey,
  decryptVault,
  formatRecoveryKey,
  generateRecoveryKeyBytes
} from '../src/utils/vaultCrypto.js';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runVaultScript(code, dir, extraEnv = {}) {
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'financas.sqlite'), ...extraEnv },
    encoding: 'utf-8'
  });
  return JSON.parse(out.trim().split('\n').at(-1));
}

// Main Logic
test('vault crypto: envelope KEK/DEK, Recovery Key e corrupção', () => {
  const recoveryKeyBytes = generateRecoveryKeyBytes();
  const formatted = formatRecoveryKey(recoveryKeyBytes);
  assert.match(formatted, /^([A-Z2-7]{4}-){13}[A-Z2-7]{3}$/); // 32 bytes + checksum 2 bytes
  assert.deepEqual(decodeRecoveryKey(formatted.toLowerCase()), recoveryKeyBytes);

  const plain = Buffer.from('SQLite format 3\0dados-teste');
  const created = createVault(plain, {
    passphrase: 'passphrase-longa-1',
    recoveryKeyBytes
  });
  assert.equal(
    decryptVault(created.buffer, { passphrase: 'passphrase-longa-1' }).plain.toString(),
    plain.toString()
  );
  assert.equal(
    decryptVault(created.buffer, { recoveryKey: formatted }).plain.toString(),
    plain.toString()
  );
  assert.throws(() => decryptVault(created.buffer, { passphrase: 'errada-errada-errada' }));
  const corrupted = Buffer.from(created.buffer);
  corrupted[corrupted.length - 1] ^= 0xff;
  assert.throws(() => decryptVault(corrupted, { passphrase: 'passphrase-longa-1' }));
  const tamperedHeader = Buffer.from(created.buffer.toString('utf-8').replace('"generation":1', '"generation":9'), 'utf-8');
  assert.throws(() => decryptVault(tamperedHeader, { passphrase: 'passphrase-longa-1' }));
});

test('Cofre: migração opt-in, lock/unlock, corrupção, backup/restauro, desativar', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-vault-'));
  const code = `
    import fs from 'node:fs';
    import path from 'node:path';
    import { initDatabase, getDatabase, validateDatabaseBuffer } from './src/db/database.js';
    import * as vault from './src/services/vaultService.js';
    import * as backup from './src/services/backupService.js';

    const dir = path.dirname(process.env.DB_PATH);
    const db = initDatabase();
    const accountId = db.prepare('SELECT id FROM accounts ORDER BY id LIMIT 1').get().id;
    const insertTx = (description) => getDatabase().prepare(
      "INSERT INTO transactions (account_id, date, amount, description, type, source) VALUES (?, '2026-01-10', -500, ?, 'EXPENSE', 'MANUAL')"
    ).run(accountId, description);
    insertTx('ANTES-COFRE');

    // Recovery Key errada: migração recusada e BD em claro intacta.
    const prep1 = vault.prepareEnableVault();
    let wrongRecovery = null;
    try {
      vault.enableVault({
        pending_id: prep1.pending_id, passphrase: 'passphrase-longa-1',
        passphrase_confirm: 'passphrase-longa-1',
        recovery_key: 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AA',
        confirm: 'ATIVAR COFRE'
      });
    } catch (e) { wrongRecovery = e.status; }
    const plainIntactAfterRefusal = fs.existsSync(process.env.DB_PATH)
      && !fs.existsSync(process.env.DB_PATH + '.vault');

    const prep = vault.prepareEnableVault();
    const enabled = vault.enableVault({
      pending_id: prep.pending_id, passphrase: 'passphrase-longa-1',
      passphrase_confirm: 'passphrase-longa-1',
      recovery_key: prep.recovery_key, confirm: 'ATIVAR COFRE'
    });
    const afterEnable = {
      plain: fs.existsSync(process.env.DB_PATH),
      vault: fs.existsSync(process.env.DB_PATH + '.vault'),
      bak: fs.existsSync(process.env.DB_PATH + '.pre-vault.bak'),
      mode: fs.statSync(process.env.DB_PATH + '.vault').mode & 0o777
    };
    insertTx('DENTRO-COFRE');
    vault.flushVault();
    vault.lockVault();
    let lockedStatus = null;
    try { getDatabase(); } catch (e) { lockedStatus = e.status; }
    let wrongPass = null;
    try { vault.unlockVault({ passphrase: 'errada-errada-errada' }); } catch (e) { wrongPass = e.status; }

    // Corromper a geração atual: unlock cai para a geração anterior.
    const vaultFile = process.env.DB_PATH + '.vault';
    const corrupted = fs.readFileSync(vaultFile);
    corrupted[corrupted.length - 1] ^= 0xff;
    fs.writeFileSync(vaultFile, corrupted);
    const recovered = vault.unlockVault({ passphrase: 'passphrase-longa-1' });
    const descriptionsAfterRecovery = getDatabase()
      .prepare('SELECT description FROM transactions ORDER BY id').all().map((r) => r.description);
    const bakAfterUnlock = fs.existsSync(process.env.DB_PATH + '.pre-vault.bak');

    // Backups compatíveis em modo Cofre: criar, apagar, restaurar.
    insertTx('PARA-RESTAURAR');
    vault.flushVault();
    const encryptedBackup = backup.encryptCurrentBackup(backup.createConsistentBackupBuffer(), 'backup-pass-1');
    getDatabase().prepare("DELETE FROM transactions WHERE description = 'PARA-RESTAURAR'").run();
    vault.flushVault();
    const restoreResult = await backup.restoreBackup(encryptedBackup, 'backup-pass-1');
    const restoredCount = getDatabase()
      .prepare("SELECT COUNT(*) AS n FROM transactions WHERE description = 'PARA-RESTAURAR'").get().n;
    const auto = await backup.runAutoBackup({ force: true });

    // Exportar em claro exige credencial + confirmação.
    let exportWrong = null;
    try { vault.exportPlainDatabase({ passphrase: 'errada-errada-errada', confirm: 'EXPORTAR' }); }
    catch (e) { exportWrong = e.status; }
    const exported = vault.exportPlainDatabase({ passphrase: 'passphrase-longa-1', confirm: 'EXPORTAR' });
    const exportedCounts = validateDatabaseBuffer(exported);

    // Mudar passphrase: antiga deixa de desbloquear, nova funciona.
    vault.changeVaultPassphrase({
      current_passphrase: 'passphrase-longa-1',
      new_passphrase: 'passphrase-nova-22',
      new_passphrase_confirm: 'passphrase-nova-22'
    });
    vault.lockVault();
    let oldPass = null;
    try { vault.unlockVault({ passphrase: 'passphrase-longa-1' }); } catch (e) { oldPass = e.status; }
    const unlockRecovery = vault.unlockVault({ recovery_key: prep.recovery_key });

    // Desativar: volta a ficheiro em claro, Cofre removido, dados intactos.
    let disableWrong = null;
    try { vault.disableVault({ passphrase: 'errada-errada-errada', confirm: 'DESATIVAR COFRE' }); }
    catch (e) { disableWrong = e.status; }
    const disabled = vault.disableVault({ passphrase: 'passphrase-nova-22', confirm: 'DESATIVAR COFRE' });
    const finalDescriptions = getDatabase()
      .prepare('SELECT description FROM transactions ORDER BY id').all().map((r) => r.description);

    console.log(JSON.stringify({
      wrongRecovery, plainIntactAfterRefusal, enabled, afterEnable,
      lockedStatus, wrongPass, recovered, descriptionsAfterRecovery,
      bakAfterUnlock, restoreResult, restoredCount, autoFile: auto.filename,
      exportWrong, exportedCounts, oldPass, unlockRecovery, disableWrong,
      disabled, finalDescriptions,
      vaultAfterDisable: fs.existsSync(vaultFile),
      plainAfterDisable: fs.existsSync(process.env.DB_PATH)
    }));
  `;
  const r = runVaultScript(code, dir);
  assert.equal(r.wrongRecovery, 400);
  assert.equal(r.plainIntactAfterRefusal, true);
  assert.equal(r.enabled.enabled, true);
  assert.deepEqual(
    { ...r.afterEnable, mode: process.platform === 'win32' ? 0o600 : r.afterEnable.mode },
    { plain: false, vault: true, bak: true, mode: 0o600 }
  );
  assert.equal(r.lockedStatus, 423);
  assert.equal(r.wrongPass, 401);
  assert.equal(r.recovered.recovered_from_previous, true);
  assert.ok(r.descriptionsAfterRecovery.includes('ANTES-COFRE'));
  assert.equal(r.bakAfterUnlock, false);
  assert.equal(r.restoreResult.vault, true);
  assert.equal(r.restoredCount, 1);
  assert.ok(r.autoFile.endsWith('.sqlite.enc'));
  assert.equal(r.exportWrong, 401);
  assert.ok(r.exportedCounts.transactions >= 2);
  assert.equal(r.oldPass, 401);
  assert.equal(r.unlockRecovery.locked, false);
  assert.equal(r.disableWrong, 401);
  assert.equal(r.disabled.enabled, false);
  assert.ok(r.finalDescriptions.includes('ANTES-COFRE'));
  assert.ok(r.finalDescriptions.includes('PARA-RESTAURAR'));
  assert.equal(r.vaultAfterDisable, false);
  assert.equal(r.plainAfterDisable, true);
});

test('Cofre HTTP: gate 423, health bloqueado e escrita persistida', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-vault-http-'));
  const code = `
    import { initDatabase } from './src/db/database.js';
    import { createApp } from './src/app.js';
    initDatabase();
    const app = createApp();
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const post = async (path, body) => {
      const res = await fetch(base + path, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      });
      return { status: res.status, body: await res.json().catch(() => ({})) };
    };
    const prep = await post('/api/vault/prepare', {});
    const enable = await post('/api/vault/enable', {
      pending_id: prep.body.pending_id,
      passphrase: 'passphrase-longa-1',
      passphrase_confirm: 'passphrase-longa-1',
      recovery_key: prep.body.recovery_key,
      confirm: 'ATIVAR COFRE'
    });
    const created = await post('/api/categories', { name: 'CofreHTTP', type: 'EXPENSE' });
    const lock = await post('/api/vault/lock', {});
    const accountsLocked = await fetch(base + '/api/accounts');
    const health = await fetch(base + '/api/health');
    const healthBody = await health.json();
    const authStatus = await (await fetch(base + '/api/auth/status')).json();
    const wrongUnlock = await post('/api/vault/unlock', { passphrase: 'errada-errada-errada' });
    const unlock = await post('/api/vault/unlock', { passphrase: 'passphrase-longa-1' });
    const categories = await (await fetch(base + '/api/categories')).json();
    server.close();
    console.log(JSON.stringify({
      enableStatus: enable.status,
      createdStatus: created.status,
      lockStatus: lock.status,
      accountsLockedStatus: accountsLocked.status,
      healthStatus: health.status,
      healthDatabase: healthBody.database,
      authVaultLocked: authStatus.vault?.locked,
      wrongUnlockStatus: wrongUnlock.status,
      unlockStatus: unlock.status,
      categoryPersisted: categories.some((c) => c.name === 'CofreHTTP')
    }));
  `;
  const r = runVaultScript(code, dir, { AUTH_DISABLED: '1' });
  assert.equal(r.enableStatus, 200);
  assert.ok([200, 201].includes(r.createdStatus));
  assert.equal(r.lockStatus, 200);
  assert.equal(r.accountsLockedStatus, 423);
  assert.equal(r.healthStatus, 200);
  assert.equal(r.healthDatabase, undefined); // health não expõe estado do Cofre
  assert.equal(r.authVaultLocked, true);
  assert.equal(r.wrongUnlockStatus, 401);
  assert.equal(r.unlockStatus, 200);
  assert.equal(r.categoryPersisted, true);
});
