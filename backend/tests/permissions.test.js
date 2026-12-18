// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { auditSensitivePaths, hardenSensitivePaths } from '../src/utils/permissions.js';

const posixOnly = process.platform === 'win32' ? { skip: 'POSIX only' } : {};

test('hardenSensitivePaths aplica 0700/0600 e audit confirma', posixOnly, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-perm-'));
  const dbPath = path.join(dir, 'financas.sqlite');
  for (const name of ['financas.sqlite', 'financas.sqlite-wal', 'backup.key', 'instance.secret']) {
    fs.writeFileSync(path.join(dir, name), 'x', { mode: 0o644 });
  }
  fs.mkdirSync(path.join(dir, 'backups'), { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'backups', 'a.sqlite.enc'), 'x', { mode: 0o644 });
  fs.chmodSync(dir, 0o755);

  hardenSensitivePaths(dbPath);

  const mode = (p) => fs.statSync(p).mode & 0o777;
  assert.equal(mode(dir), 0o700);
  assert.equal(mode(dbPath), 0o600);
  assert.equal(mode(`${dbPath}-wal`), 0o600);
  assert.equal(mode(path.join(dir, 'backup.key')), 0o600);
  assert.equal(mode(path.join(dir, 'backups')), 0o700);
  assert.equal(mode(path.join(dir, 'backups', 'a.sqlite.enc')), 0o600);

  const audit = auditSensitivePaths(dbPath);
  assert.ok(audit.filter((e) => e.exists).every((e) => e.ok === true));
  assert.equal(audit.find((e) => e.name === 'auth_settings').exists, false);
  fs.rmSync(dir, { recursive: true, force: true });
});
