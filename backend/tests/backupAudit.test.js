// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('auditoria + desfazer eliminação + backup automático + restauro', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-backup-'));
  const code = `
    import fs from 'node:fs';
    import path from 'node:path';
    import { initDatabase, getDatabase } from './src/db/database.js';
    import { createTransaction, deleteTransaction } from './src/services/transactionService.js';
    import * as audit from './src/services/auditService.js';
    import * as backup from './src/services/backupService.js';
    import { encryptBackupBuffer } from './src/utils/backupCrypto.js';
    const db = initDatabase();
    const accountId = db.prepare('SELECT id FROM accounts ORDER BY id LIMIT 1').get().id;
    const tx = createTransaction({ account_id: accountId, date: '2026-01-10', description: 'TESTE APAGAR', amount: -500, type: 'EXPENSE' });
    deleteTransaction(tx.id);
    const entries = audit.listAudit();
    const del = entries.find((e) => e.action === 'TRANSACTION_DELETE');
    const undone = audit.undoAuditEntry(del.id);
    const restored = getDatabase().prepare('SELECT description FROM transactions WHERE id = ?').get(undone.restored_transaction_id);

    backup.updateAutoBackupSettings({ enabled: true, interval_hours: 24 });
    const auto = await backup.runAutoBackup({ force: true });
    const again = await backup.runAutoBackup();

    // Restauro encriptado: apagar movimento, restaurar backup anterior ao apagar
    const { tempPath } = await backup.createConsistentBackupFile();
    const plain = fs.readFileSync(tempPath);
    const encrypted = encryptBackupBuffer(plain, 'passphrase-teste');
    deleteTransaction(undone.restored_transaction_id);
    let wrongPass = null;
    try { await backup.restoreBackup(encrypted, 'errada-errada'); } catch (e) { wrongPass = e.status; }
    const restoreResult = await backup.restoreBackup(encrypted, 'passphrase-teste');
    const afterRestore = getDatabase().prepare("SELECT COUNT(*) AS n FROM transactions WHERE description = 'TESTE APAGAR'").get().n;
    const backupsDir = path.join(path.dirname(process.env.DB_PATH), 'backups');
    const preRestoreExists = fs.readdirSync(backupsDir).some((f) => f.startsWith('pre-restore-') && f.endsWith('.sqlite.enc'));
    const keyExists = fs.existsSync(path.join(path.dirname(process.env.DB_PATH), 'backup.key'));
    console.log(JSON.stringify({
      undoable: del.undoable, restoredDesc: restored?.description,
      autoFile: auto.filename, autoEncrypted: auto.encrypted, againSkipped: again.skipped,
      wrongPass, restored: restoreResult.restored, afterRestore, preRestoreExists, keyExists
    }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite'), BACKUP_PASSPHRASE: 'passphrase-teste' },
    encoding: 'utf-8'
  });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(r.undoable, true);
  assert.equal(r.restoredDesc, 'TESTE APAGAR');
  assert.ok(r.autoFile.endsWith('.sqlite.enc'));
  assert.equal(r.autoEncrypted, true);
  assert.equal(r.againSkipped, true);
  assert.equal(r.wrongPass, 400);
  assert.equal(r.restored, true);
  assert.equal(r.afterRestore, 1);
  assert.equal(r.preRestoreExists, true);
  assert.equal(r.keyExists, true);
});
