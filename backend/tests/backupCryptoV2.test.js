// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  decryptAnyBackupBuffer,
  encryptBackupBuffer,
  encryptBackupBufferV2
} from '../src/utils/backupCrypto.js';
import {
  backupKeyPath,
  ensureBackupKey,
  exportRecoveryKit,
  importRecoveryKit,
  readBackupKey
} from '../src/utils/backupKey.js';

// Variables
const plain = Buffer.from('SQLite format 3\0conteudo-de-teste');

test('backup v2: roundtrip com chave local e com passphrase', () => {
  const key = crypto.randomBytes(32);
  const encrypted = encryptBackupBufferV2(plain, { key, passphrase: 'passphrase-teste' });
  assert.deepEqual(decryptAnyBackupBuffer(encrypted, { key }), plain);
  assert.deepEqual(decryptAnyBackupBuffer(encrypted, { passphrase: 'passphrase-teste' }), plain);
  // Passphrase errada cai para a chave local correta.
  assert.deepEqual(
    decryptAnyBackupBuffer(encrypted, { key, passphrase: 'errada-errada' }),
    plain
  );
});

test('backup v2: chave errada e ficheiro corrompido são rejeitados', () => {
  const key = crypto.randomBytes(32);
  const encrypted = encryptBackupBufferV2(plain, { key });
  assert.throws(() => decryptAnyBackupBuffer(encrypted, { key: crypto.randomBytes(32) }));
  const corrupted = Buffer.from(encrypted);
  corrupted[corrupted.length - 1] ^= 0xff;
  assert.throws(() => decryptAnyBackupBuffer(corrupted, { key }));
  assert.throws(() => decryptAnyBackupBuffer(Buffer.from('lixo'), { key }));
});

test('backup v1 legado continua a restaurar com passphrase', () => {
  const encrypted = encryptBackupBuffer(plain, 'passphrase-teste');
  assert.deepEqual(decryptAnyBackupBuffer(encrypted, { passphrase: 'passphrase-teste' }), plain);
  assert.throws(() => decryptAnyBackupBuffer(encrypted, { passphrase: 'errada-errada' }));
});

test('backup.key: gerada fora de backups/, 0600, kit exporta/importa', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-key-'));
  const dbPath = path.join(dir, 'financas.sqlite');
  const key = ensureBackupKey(dbPath);
  assert.equal(key.length, 32);
  assert.equal(backupKeyPath(dbPath), path.join(dir, 'backup.key'));
  assert.deepEqual(ensureBackupKey(dbPath), key);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(backupKeyPath(dbPath)).mode & 0o777, 0o600);
  }
  const kit = exportRecoveryKit(dbPath);
  const otherDb = path.join(dir, 'outro', 'financas.sqlite');
  importRecoveryKit(otherDb, JSON.stringify(kit));
  assert.deepEqual(readBackupKey(otherDb), key);
  assert.throws(() => importRecoveryKit(otherDb, 'nao-e-uma-chave'));
});
