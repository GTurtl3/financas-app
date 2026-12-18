// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  assertSafeBindConfiguration,
  isAllowedHostname,
  isAllowedOrigin,
  parseAllowedHosts
} from '../src/middleware/localAccessGuard.js';
import { createApp } from '../src/app.js';

// Empacotamento: hosts permitidos explícitos (Tailscale) e bind em contentor
test('ALLOWED_HOSTS é lista exata, sem wildcard', () => {
  const hosts = parseAllowedHosts(' PC.Exemplo.ts.net , outro.local ');
  assert.deepEqual(hosts, ['pc.exemplo.ts.net', 'outro.local']);
  assert.equal(isAllowedHostname('pc.exemplo.ts.net', hosts), true);
  assert.equal(isAllowedHostname('evil.example', hosts), false);
  assert.equal(isAllowedHostname('127.0.0.1', hosts), true);
  assert.equal(isAllowedOrigin('https://pc.exemplo.ts.net', 'http://localhost:3001', hosts), true);
  assert.equal(isAllowedOrigin('https://evil.example', 'http://localhost:3001', hosts), false);
});

test('bind fora de loopback exige token ou contentor local-only', () => {
  assert.throws(() => assertSafeBindConfiguration('0.0.0.0', ''));
  assert.doesNotThrow(() => assertSafeBindConfiguration('0.0.0.0', '', { containerLocalOnly: true }));
  assert.doesNotThrow(() => assertSafeBindConfiguration('0.0.0.0', 'x'.repeat(16)));
  assert.doesNotThrow(() => assertSafeBindConfiguration('127.0.0.1', ''));
});

test('backend serve frontend compilado e fallback SPA sem engolir /api', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-static-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<h1>Finanças</h1>');
  process.env.STATIC_DIR = dir;
  process.env.AUTH_DISABLED = '1';
  const server = createApp().listen(0, '127.0.0.1');
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /Finanças/);
    const spa = await fetch(`${base}/planeamento`);
    assert.equal(spa.status, 200);
    const api404 = await fetch(`${base}/api/nao-existe`);
    assert.equal(api404.status, 404);
    assert.match((await api404.json()).error, /não encontrado/i);
  } finally {
    delete process.env.STATIC_DIR;
    delete process.env.AUTH_DISABLED;
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
