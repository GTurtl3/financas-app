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
import { createApp, databaseErrorMessage } from '../src/app.js';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// fileURLToPath trata de D:\ no Windows; URL.pathname daria /D:/... e path.resolve duplicava a drive.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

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
  fs.writeFileSync(path.join(dir, 'sw.js'), '// sw');
  process.env.STATIC_DIR = dir;
  process.env.AUTH_DISABLED = '1';
  const server = createApp().listen(0, '127.0.0.1');
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    assert.match(home.headers.get('cache-control') || '', /no-cache/);
    const sw = await fetch(`${base}/sw.js`);
    assert.match(sw.headers.get('cache-control') || '', /no-cache/);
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

test('erro readonly da BD vira mensagem legível PT-PT (i18n EN)', () => {
  const message = databaseErrorMessage({ code: 'SQLITE_READONLY', message: 'attempt to write a readonly database' });
  assert.match(message, /só de leitura/);
  assert.match(message, /force-recreate/);
  assert.equal(databaseErrorMessage(new Error('outro')), null);
});

test('entrypoint corrige volume root-owned e larga para node; falha de chown é clara', (t) => {
  // Entrypoint POSIX (sh/chown/setpriv); no Windows só os checks estáticos abaixo correm.
  if (process.platform === 'win32') return t.skip('POSIX only');
  const entrypoint = path.join(repoRoot, 'docker-entrypoint.sh');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-entry-'));
  const dataDir = path.join(dir, 'data');
  const binDir = path.join(dir, 'bin');
  fs.mkdirSync(dataDir);
  fs.mkdirSync(binDir);
  fs.writeFileSync(path.join(dataDir, 'financas.sqlite'), 'db');
  const stub = (name, body) => {
    const file = path.join(binDir, name);
    fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  };
  stub('id', 'echo 0');
  stub('chown', 'echo "chown $@" >> "$STUB_LOG"; [ "$CHOWN_FAIL" = "1" ] && exit 1; exit 0');
  stub('setpriv', 'echo "setpriv $@" >> "$STUB_LOG"; while [ "${1#--}" != "$1" ]; do shift; done; exec "$@"');
  const env = {
    ...process.env,
    PATH: `${binDir}:${process.env.PATH}`,
    FINANCAS_DATA_DIR: dataDir,
    // Ficheiros pertencem ao utilizador atual, não a "nobody": simula
    // volume root-owned visto pelo utilizador da app.
    FINANCAS_APP_USER: 'nobody',
    STUB_LOG: path.join(dir, 'stub.log')
  };
  const ok = spawnSync('sh', [entrypoint, 'echo', 'app-arrancou'], { env, encoding: 'utf-8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /app-arrancou/);
  const log = fs.readFileSync(env.STUB_LOG, 'utf-8');
  assert.match(log, /chown -R nobody:nobody/);
  assert.match(log, /setpriv --reuid=nobody --regid=nobody --clear-groups --inh-caps=-all --ambient-caps=-all --bounding-set=-all/);

  const fail = spawnSync('sh', [entrypoint, 'echo', 'nao-devia'], {
    env: { ...env, CHOWN_FAIL: '1' }, encoding: 'utf-8'
  });
  assert.notEqual(fail.status, 0);
  assert.match(fail.stderr, /force-recreate/);
  assert.match(fail.stderr, /not deleted/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('composes e instaladores trazem caps do entrypoint e force-recreate', () => {
  for (const file of ['docker-compose.yml', 'compose.release.yml', 'install.sh', 'install.ps1']) {
    const content = fs.readFileSync(path.join(repoRoot, file), 'utf-8');
    assert.match(content, /cap_add: \[CHOWN, DAC_READ_SEARCH, SETUID, SETGID\]/, file);
  }
  for (const file of ['install.sh', 'install.ps1']) {
    assert.match(fs.readFileSync(path.join(repoRoot, file), 'utf-8'), /up -d --force-recreate/, file);
  }
  const dockerfile = fs.readFileSync(path.join(repoRoot, 'Dockerfile'), 'utf-8');
  assert.match(dockerfile, /ENTRYPOINT \["\/usr\/local\/bin\/docker-entrypoint\.sh"\]/);
  assert.doesNotMatch(dockerfile, /^USER node$/m);
});

test('entrypoint sem CRLF: .gitattributes eol=lf e Dockerfile normaliza CR', () => {
  const attrs = fs.readFileSync(path.join(repoRoot, '.gitattributes'), 'utf-8');
  assert.match(attrs, /^\*\.sh text eol=lf$/m);
  assert.match(attrs, /^Dockerfile text eol=lf$/m);
  const dockerfile = fs.readFileSync(path.join(repoRoot, 'Dockerfile'), 'utf-8');
  assert.match(dockerfile, /sed -i 's\/\\r\$\/\/' \/usr\/local\/bin\/docker-entrypoint\.sh/);
  assert.match(dockerfile, /grep -qx '#!\/bin\/sh'/);
  const entrypoint = fs.readFileSync(path.join(repoRoot, 'docker-entrypoint.sh'));
  assert.equal(entrypoint.includes(0x0d), false, 'docker-entrypoint.sh nao pode ter CR');
  assert.equal(entrypoint.subarray(0, 10).toString(), '#!/bin/sh\n');
});

test('prebuild desktop (prepare-icon) corre em qualquer SO; import dinâmico usa file://', () => {
  // Auditoria: nenhum import() dinâmico de caminho filesystem sem pathToFileURL
  // (no Windows, import('D:\\...') rebenta com ERR_UNSUPPORTED_ESM_URL_SCHEME).
  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist' || entry.name === 'target') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|mjs)$/.test(entry.name)) {
        const text = fs.readFileSync(full, 'utf-8');
        if (/import\s*\(\s*path\./.test(text)) offenders.push(path.relative(repoRoot, full));
      }
    }
  };
  for (const dir of ['apps', 'backend/src', 'backend/tests', 'frontend/scripts', 'scripts']) {
    const full = path.join(repoRoot, dir);
    if (fs.existsSync(full)) walk(full);
  }
  assert.deepEqual(offenders, [], `import() de caminho sem pathToFileURL: ${offenders.join(', ')}`);

  // Execução real do prebuild desktop (verify-windows cobre o Windows).
  const script = path.join(repoRoot, 'apps', 'desktop', 'scripts', 'prepare-icon.mjs');
  const run = spawnSync(process.execPath, [script], { encoding: 'utf-8' });
  assert.equal(run.status, 0, run.stderr);
  const icon = path.join(repoRoot, 'apps', 'desktop', 'src-tauri', 'icons', 'icon.png');
  assert.equal(fs.existsSync(icon), true, 'ícone desktop gerado');
  assert.ok(fs.statSync(icon).size > 0);
});
