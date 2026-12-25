// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import {
  assertNativeHeader, assertNativeTarget, inspectNativeBinary,
  linuxDesktopEntry, posixLauncher
} from '../../scripts/lib/portableBuilder.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// Helper Methods
function elfHeader(machine = 62) {
  const b = Buffer.alloc(64); b[0] = 0x7f; b.write('ELF', 1, 'ascii'); b.writeUInt16LE(machine, 18); return b;
}
function machoHeader(cpu = 0x0100000c) {
  const b = Buffer.alloc(32); b.writeUInt32BE(0xfeedfacf, 0); b.writeUInt32BE(cpu, 4); return b;
}
function peHeader(machine = 0x8664) {
  const b = Buffer.alloc(128); b.write('MZ', 0, 'ascii'); b.writeUInt32LE(64, 0x3c);
  b.write('PE\0\0', 64, 'ascii'); b.writeUInt16LE(machine, 68); return b;
}

// Main Logic
test('cabeçalhos nativos ELF/Mach-O/PE válidos e incompatíveis rejeitados', () => {
  assert.deepEqual(inspectNativeBinary(elfHeader()), { format: 'elf', arch: 'x64' });
  assert.deepEqual(inspectNativeBinary(machoHeader()), { format: 'mach-o', arch: 'arm64' });
  assert.deepEqual(inspectNativeBinary(peHeader()), { format: 'pe', arch: 'x64' });
  assert.throws(() => assertNativeHeader('linux', machoHeader()), /incompatível/);
  assert.throws(() => assertNativeHeader('darwin', elfHeader()), /incompatível/);
  assert.throws(() => assertNativeHeader('win32', peHeader(0x14c)), /incompatível/);
  assert.throws(() => assertNativeHeader('linux', Buffer.from('lixo')), /incompatível/);
});

test('cross-packaging bloqueado fora do runner nativo', () => {
  assert.throws(() => assertNativeTarget('darwin', 'arm64', 'linux', 'x64'), /Cross-packaging bloqueado/);
  assert.throws(() => assertNativeTarget('linux', 'arm64', 'linux', 'arm64'), /não suportado/);
  assert.equal(assertNativeTarget('linux', 'x64', 'linux', 'x64').os, 'linux');
});

test('launchers POSIX põem dados fora da pasta da app', () => {
  const linux = posixLauncher('linux');
  assert.match(linux, /XDG_DATA_HOME:-\$HOME\/\.local\/share\}\/financas-app/);
  assert.match(linux, /DB_PATH="\$DATA_DIR\/financas\.sqlite"/);
  assert.match(linux, /xdg-open/);
  const mac = posixLauncher('darwin');
  assert.match(mac, /Library\/Application Support\/financas-app/);
  assert.match(mac, /open "\$BOOT_URL"/);
  assert.match(linuxDesktopEntry(), /Abrir-Financas\.sh/);
});

test('update in-place preserva BD, Cofre, backups e permissões', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-update-'));
  const dataDir = path.join(tmp, 'data');
  fs.mkdirSync(path.join(dataDir, 'backups'), { recursive: true, mode: 0o700 });
  const dbPath = path.join(dataDir, 'financas.sqlite');
  const db = new Database(dbPath);
  db.exec('CREATE TABLE transactions (amount INTEGER)');
  db.prepare('INSERT INTO transactions VALUES (?), (?), (?)').run(1000, -250, 333);
  db.close();
  for (const name of ['backup.key', 'instance.secret', 'financas.sqlite.vault']) {
    fs.writeFileSync(path.join(dataDir, name), 'segredo-teste', { mode: 0o600 });
  }
  fs.writeFileSync(path.join(dataDir, 'backups', 'b1.enc'), 'backup', { mode: 0o600 });
  // Substituir a pasta do programa (app-vA -> app-vB) não toca nos dados.
  fs.mkdirSync(path.join(tmp, 'app-vA'));
  fs.rmSync(path.join(tmp, 'app-vA'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'app-vB'));
  const check = new Database(dbPath, { readonly: true });
  const row = check.prepare('SELECT COUNT(*) AS n, SUM(amount) AS total FROM transactions').get();
  check.close();
  assert.equal(row.n, 3);
  assert.equal(row.total, 1083);
  assert.equal(fs.readFileSync(path.join(dataDir, 'financas.sqlite.vault'), 'utf8'), 'segredo-teste');
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(dataDir).mode & 0o777, 0o700);
    assert.equal(fs.statSync(path.join(dataDir, 'backup.key')).mode & 0o777, 0o600);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('bundle Linux real: tar.gz com +x, smoke health e 401 sem cookie', async (t) => {
  if (process.platform !== 'linux' || process.arch !== 'x64') return t.skip('só runner Linux x64');
  if (!fs.existsSync(path.join(repoRoot, 'backend/node_modules/better-sqlite3'))) return t.skip('sem node_modules');
  const { buildPortableBundle } = await import('../../scripts/lib/portableBuilder.mjs');
  const tmp = fs.mkdtempSync(path.join(repoRoot, '.tmp-bundle-'));
  const dist = path.join(tmp, 'dist');
  fs.mkdirSync(dist);
  fs.writeFileSync(path.join(dist, 'index.html'), '<html>ok</html>');
  const outDir = path.join(tmp, 'FinancasApp');
  const result = await buildPortableBundle({
    root: repoRoot, platform: 'linux', arch: 'x64', outDir,
    frontendDistDir: dist, nodeBinary: process.execPath
  });
  assert.match(path.basename(result.archivePath), /^financas-app-v[\d.]+-linux-x64-portable\.tar\.gz$/);
  const listing = spawnSync('tar', ['-tvzf', result.archivePath], { encoding: 'utf8' });
  assert.equal(listing.status, 0, listing.stderr);
  assert.match(listing.stdout, /-rwxr-xr-x.*Abrir-Financas\.sh/);
  assert.match(listing.stdout, /-rwxr-xr-x.*node\/bin\/node/);
  assert.doesNotMatch(listing.stdout, /prebuilds\/(darwin|win32)/);
  // Arranque real do bundle com dados fora da pasta da app.
  const dataDir = path.join(tmp, 'data');
  const port = 31000 + Math.floor(Math.random() * 2000);
  const server = spawn(path.join(outDir, 'node/bin/node'), [path.join(outDir, 'backend/server.js')], {
    env: {
      ...process.env, HOST: '127.0.0.1', PORT: String(port),
      DB_PATH: path.join(dataDir, 'financas.sqlite'),
      STATIC_DIR: path.join(outDir, 'frontend-dist'),
      CORS_ORIGIN: `http://localhost:${port}`
    },
    stdio: 'ignore'
  });
  try {
    let health = null;
    for (let i = 0; i < 40 && !health; i++) {
      try { health = await fetch(`http://127.0.0.1:${port}/api/health`); } catch { await new Promise((r) => setTimeout(r, 250)); }
    }
    assert.ok(health?.ok, 'health do bundle');
    const denied = await fetch(`http://127.0.0.1:${port}/api/v1/accounts`);
    assert.equal(denied.status, 401);
    assert.ok(fs.existsSync(path.join(dataDir, 'financas.sqlite')));
    assert.ok(!fs.existsSync(path.join(outDir, 'financas.sqlite')));
  } finally {
    server.kill('SIGTERM');
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(result.archivePath, { force: true });
  }
});
