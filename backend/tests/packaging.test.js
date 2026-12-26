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
  const installSh = fs.readFileSync(path.join(repoRoot, 'install.sh'), 'utf-8');
  assert.ok(installSh.indexOf('--dry-run') < installSh.indexOf('mkdir -p "$INSTALL_DIR"'), 'dry-run não escreve nada');
  assert.match(installSh, /chmod 700/);
  assert.match(installSh, /compose\.release\.yml\.bak/);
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
  const iconsDir = path.join(repoRoot, 'apps', 'desktop', 'src-tauri', 'icons');
  const pngSize = (buf) => [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  for (const [name, size] of [['icon.png', 512], ['32x32.png', 32], ['128x128.png', 128], ['128x128@2x.png', 256]]) {
    const buf = fs.readFileSync(path.join(iconsDir, name));
    assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `${name} é PNG`);
    assert.deepEqual(pngSize(buf), [size, size], `${name} tem ${size}x${size}`);
  }
  // Windows: icon.ico válido com PNG embebidos (o bundler exige-o).
  const ico = fs.readFileSync(path.join(iconsDir, 'icon.ico'));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1, 'ico tipo ícone');
  const icoCount = ico.readUInt16LE(4);
  assert.ok(icoCount >= 4, 'ico com vários tamanhos');
  const icoSizes = [];
  for (let i = 0; i < icoCount; i++) {
    const entry = 6 + i * 16;
    const size = ico[entry] === 0 ? 256 : ico[entry];
    const bytes = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    assert.equal(ico.readUInt16LE(entry + 6), 32, 'ico 32bpp');
    assert.deepEqual(pngSize(ico.subarray(offset, offset + bytes)), [size, size], `ico ${size}px é PNG desse tamanho`);
    icoSizes.push(size);
  }
  assert.ok(icoSizes.includes(256) && icoSizes.includes(32), 'ico inclui 32 e 256');
  // macOS: icon.icns válido.
  const icns = fs.readFileSync(path.join(iconsDir, 'icon.icns'));
  assert.equal(icns.subarray(0, 4).toString('ascii'), 'icns');
  assert.equal(icns.readUInt32BE(4), icns.length, 'icns comprimento total');
  // A config Tauri referencia só ícones que o prebuild gera.
  const conf = JSON.parse(fs.readFileSync(path.join(repoRoot, 'apps', 'desktop', 'src-tauri', 'tauri.conf.json'), 'utf-8'));
  for (const rel of conf.bundle.icon) {
    assert.equal(fs.existsSync(path.join(repoRoot, 'apps', 'desktop', 'src-tauri', rel)), true, `bundle.icon existe: ${rel}`);
  }
  assert.ok(conf.bundle.icon.includes('icons/icon.ico'), 'bundle inclui icon.ico (Windows)');
  assert.ok(conf.bundle.icon.includes('icons/icon.icns'), 'bundle inclui icon.icns (macOS)');
});

test('release: artefactos aninhados achatados, só ficheiros, checksums certos', () => {
  // Reproduz o download-artifact merge-multiple: bundle Tauri aninhado
  // (dist/appimage/..., dist/deb/...) fazia gh release create dist/* rebentar
  // com "read dist/appimage: is a directory".
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-release-'));
  const dist = path.join(dir, 'dist');
  const write = (rel, content) => {
    const full = path.join(dist, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  };
  write('FinancasApp-windows-portable.zip', 'zip');
  write('linux/financas-app-v1.1.4-linux-x64-portable.tar.gz', 'tar');
  write('appimage/FinancasApp_1.0.0_amd64.AppImage', 'appimage');
  write('deb/FinancasApp_1.0.0_amd64.deb', 'deb');
  write('msi/FinancasApp_1.0.0_x64_en-US.msi', 'msi');
  write('dmg/FinancasApp_1.0.0_aarch64.dmg', 'dmg');
  // Ferramentas do bundler nunca vão para a release (lixo da v1.1.4).
  write('appimage/linuxdeploy-07333c6-x86_64.AppImage', 'tool');
  write('appimage/linuxdeploy-plugin-appimage.AppImage', 'tool');
  const script = path.join(repoRoot, 'scripts', 'flatten-release.mjs');
  const run = spawnSync(process.execPath, [script, dist], { encoding: 'utf-8' });
  assert.equal(run.status, 0, run.stderr);
  const entries = fs.readdirSync(dist, { withFileTypes: true });
  assert.ok(entries.every((entry) => entry.isFile()), 'dist/ só tem ficheiros, sem pastas');
  // flatten renomeia legados para a versão atual do package.json (não fixa).
  const version = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf-8')).version;
  assert.deepEqual(
    entries.map((entry) => entry.name).sort(),
    [
      'SHA256SUMS.txt',
      'financas-app-v1.1.4-linux-x64-portable.tar.gz',
      `financas-app-v${version}-linux-x64-desktop.AppImage`,
      `financas-app-v${version}-linux-x64-desktop.deb`,
      `financas-app-v${version}-macos-arm64-desktop.dmg`,
      `financas-app-v${version}-windows-x64-desktop.msi`,
      `financas-app-v${version}-windows-x64-portable.zip`
    ]
  );
  const sums = fs.readFileSync(path.join(dist, 'SHA256SUMS.txt'), 'utf-8').trim().split('\n');
  assert.equal(sums.length, 6, 'checksums sem o próprio SHA256SUMS.txt');
  for (const line of sums) {
    const [hash, name] = line.split('  ');
    assert.equal(name.includes('/'), false, `checksum sem caminho aninhado: ${name}`);
    assert.equal(fs.existsSync(path.join(dist, name)), true, name);
    assert.match(hash, /^[0-9a-f]{64}$/);
  }
  // Colisão de basename entre pastas é recusada, nunca sobrescreve em silêncio.
  write('a/financas-app-v1.1.4-windows-x64-portable.zip', '1');
  write('b/financas-app-v1.1.4-windows-x64-portable.zip', '2');
  const clash = spawnSync(process.execPath, [script, dist], { encoding: 'utf-8' });
  assert.notEqual(clash.status, 0);
  assert.match(clash.stderr, /Colisão/);
  fs.rmSync(path.join(dist, 'a'), { recursive: true, force: true });
  fs.rmSync(path.join(dist, 'b'), { recursive: true, force: true });
  write('notas.txt', 'lixo');
  const unknown = spawnSync(process.execPath, [script, dist], { encoding: 'utf-8' });
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.stderr, /inesperado/);
  fs.rmSync(dir, { recursive: true, force: true });

  // O workflow (preparado em packaging/ ou já ativo) usa o flatten e só
  // sobe ficheiros (nunca dist/* às cegas).
  const prepared = path.join(repoRoot, 'packaging', 'release', 'release.yml');
  const active = path.join(repoRoot, '.github', 'workflows', 'release.yml');
  const workflow = fs.readFileSync(fs.existsSync(prepared) ? prepared : active, 'utf-8');
  assert.match(workflow, /node scripts\/flatten-release\.mjs dist/);
  assert.doesNotMatch(workflow, /gh release create "\$GITHUB_REF_NAME" dist\/\*/);
  // Publicação idempotente via script (rerun faz upload --clobber).
  assert.match(workflow, /node scripts\/publish-release\.mjs "\$GITHUB_REF_NAME" dist/);
});

test('versão sincronizada em todos os pacotes e Tauri', () => {
  const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(repoRoot, rel), 'utf-8'));
  const version = readJson('package.json').version;
  assert.match(version, /^\d+\.\d+\.\d+$/);
  for (const rel of ['backend/package.json', 'frontend/package.json', 'apps/desktop/package.json', 'apps/mobile/package.json', 'apps/desktop/src-tauri/tauri.conf.json']) {
    assert.equal(readJson(rel).version, version, rel);
  }
  const cargo = fs.readFileSync(path.join(repoRoot, 'apps/desktop/src-tauri/Cargo.toml'), 'utf-8');
  assert.match(cargo, new RegExp(`^version = "${version.replaceAll('.', '\\.')}"`, 'm'));
});
