// Auditoria resto-release: check-version chamado, lockfiles desktop/mobile,
// versionCode APK, latest só em release, Docker allowlist, gate de dados
// pessoais, release idempotente, .rpm e docker-build no CI (packaging/).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkVersion, collectVersions } from '../../scripts/check-version.mjs';
import { versionCodeFor, patchBuildGradle } from '../../scripts/set-android-version.mjs';
import { findPersonalDataViolations, trackedFiles } from '../../scripts/check-tracked-personal-data.mjs';
import { flattenRelease } from '../../scripts/flatten-release.mjs';
import { publishRelease } from '../../scripts/publish-release.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf-8');
// Workflows preparados em packaging/ (David move para .github/workflows/,
// a integração não tem essa permissão): preferir a cópia preparada, mas
// depois do movimento os testes têm de passar com o workflow ativo.
const readWorkflow = (prepared, active) =>
  read(fs.existsSync(path.join(repoRoot, prepared)) ? prepared : active);
const ciWorkflow = () => readWorkflow('packaging/ci/ci.yml', '.github/workflows/ci.yml');
const releaseWorkflow = () => readWorkflow('packaging/release/release.yml', '.github/workflows/release.yml');
const publishWorkflow = () => readWorkflow('packaging/security/publish-image.yml', '.github/workflows/publish-image.yml');

test('check-version: sincronizada incl. lockfiles desktop/mobile; tag errada falha', () => {
  const version = checkVersion();
  assert.equal(checkVersion(`v${version}`), version);
  assert.throws(() => checkVersion('v0.0.1'), /não corresponde/);
  const versions = collectVersions();
  for (const rel of ['apps/desktop/package-lock.json', 'apps/mobile/package-lock.json']) {
    assert.equal(versions[rel], version, rel);
    const lock = JSON.parse(read(rel));
    assert.equal(lock.lockfileVersion, 3, rel);
    assert.ok(Object.keys(lock.packages).length > 1, `${rel} tem dependências resolvidas`);
  }
});

test('check-version e gate são chamados nos workflows packaging', () => {
  for (const [name, workflow] of [['ci', ciWorkflow()], ['release', releaseWorkflow()], ['publish-image', publishWorkflow()]]) {
    assert.match(workflow, /node scripts\/check-version\.mjs/, name);
  }
  assert.match(ciWorkflow(), /node scripts\/check-tracked-personal-data\.mjs/);
  assert.match(publishWorkflow(), /node scripts\/check-tracked-personal-data\.mjs/);
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.scripts['check:version'], 'node scripts/check-version.mjs');
});

test('release Windows Zip: versão sem quoting node -p escapado no pwsh', () => {
  const workflow = releaseWorkflow();
  // Regressão v1.2.0: $(node -p \"require(...)\") no pwsh entrega as barras
  // ao Node -> SyntaxError: Expected unicode escape, e o fail-fast cancela
  // os jobs macOS. A versão lê-se com ConvertFrom-Json nativo.
  assert.doesNotMatch(workflow, /node -p/);
  assert.doesNotMatch(workflow, /\\"/);
  assert.match(workflow, /ConvertFrom-Json\)\.version/);
  assert.match(workflow, /Compress-Archive -Path dist-windows\/FinancasApp -DestinationPath "financas-app-v\$version-windows-x64-portable\.zip"/);
});

test('release macOS: runner arm64 suportado, sem label macos-14 retirado', () => {
  const workflow = releaseWorkflow();
  // Regressão v1.2.0/v1.2.1: o GitHub retirou a imagem macos-14 a
  // 2026-11-02; macos-portable e desktop (macos) eram cancelados após 1s
  // e o job release ficava skipped. Não era concurrency nem fail-fast:
  // desktop tem fail-fast: false e macos-portable é um job separado.
  assert.doesNotMatch(workflow, /(?:runs-on:|- os:) macos-14/);
  assert.match(workflow, /runs-on: macos-15 # arm64 nativo/);
  assert.match(workflow, /- os: macos-15 # arm64 nativo/);
  assert.equal((workflow.match(/macos-15/g) || []).length, 2);
});

test('versionCode APK: estável, crescente, derivado da versão', () => {
  assert.equal(versionCodeFor('1.1.4'), 1001004);
  assert.equal(versionCodeFor('v1.1.4'), 1001004);
  assert.ok(versionCodeFor('1.1.5') > versionCodeFor('1.1.4'));
  assert.ok(versionCodeFor('1.2.0') > versionCodeFor('1.1.999'));
  assert.ok(versionCodeFor('2.0.0') > versionCodeFor('1.999.999'));
  assert.throws(() => versionCodeFor('1.1000.0'), /colidiria/);
  assert.throws(() => versionCodeFor('1.1'), /inválida/);
  const gradle = 'android {\n  defaultConfig {\n    versionCode 1\n    versionName "1.0"\n  }\n}\n';
  const patched = patchBuildGradle(gradle, '1.1.4');
  assert.match(patched, /versionCode 1001004/);
  assert.match(patched, /versionName "1\.1\.4"/);
  // Idempotente: aplicar outra vez não muda nada.
  assert.equal(patchBuildGradle(patched, '1.1.4'), patched);
  assert.throws(() => patchBuildGradle('android {}', '1.1.4'), /versionCode/);
  assert.doesNotMatch(releaseWorkflow(), /set-android-version/); // APK fora dos oficiais v1.2.0
});

test('gate dados pessoais: apanha o que o grep antigo deixava passar', () => {
  const bad = [
    'backend/.env.production', 'a/financas.sqlite-wal', 'a/financas.sqlite3-shm',
    'a/backup.key', 'a/instance.secret', 'a/auth-sessions.json',
    'a/financas-kit-recuperacao.json', 'a/financas.vault', 'a/backup.enc',
    'a/extrato.ofx', 'a/extrato.mt940', 'a/extrato.pdf', 'a/chave.pem',
    'a/id_rsa', '.npmrc', 'a/credentials.json', 'a/service-account-x.json',
    'node_modules/x/index.js', 'data/notas.txt', 'backups/x.txt',
    'frontend/src/components/imports/extrato.csv', 'a/cofre.kdbx'
  ];
  const violations = findPersonalDataViolations(bad);
  assert.deepEqual(violations.map((v) => v.path), bad);
  const good = [
    '.env.example', 'backend/.env.example',
    'frontend/src/components/imports/StatementUploadCard.vue',
    'backend/src/app.js', 'backend/src/db/schema.sql', 'README.md'
  ];
  assert.deepEqual(findPersonalDataViolations(good), []);
  // O repo real está limpo e a CLI falha alto com um caminho plantado.
  assert.deepEqual(findPersonalDataViolations(trackedFiles(repoRoot)), []);
  const run = spawnSync(process.execPath,
    [path.join(repoRoot, 'scripts/check-tracked-personal-data.mjs'), 'x/.env'],
    { encoding: 'utf-8' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /x\/\.env/);
});

test('Docker COPY allowlist: sem COPY de pastas inteiras, contexto allowlist', () => {
  const dockerfile = read('Dockerfile');
  assert.doesNotMatch(dockerfile, /^COPY (frontend|backend)\/ \.\//m);
  for (const copy of [
    'COPY frontend/index.html frontend/vite.config.js frontend/postcss.config.js ./',
    'COPY frontend/public ./public',
    'COPY frontend/scripts ./scripts',
    'COPY frontend/src ./src',
    'COPY backend/package.json backend/package-lock.json ./',
    'COPY backend/server.js ./',
    'COPY backend/src ./src',
    'COPY backend/scripts/bootstrap-url.mjs ./scripts/bootstrap-url.mjs'
  ]) {
    assert.ok(dockerfile.includes(copy), copy);
  }
  // Tudo o que o Dockerfile copia existe no repo.
  for (const rel of [
    'frontend/index.html', 'frontend/vite.config.js',
    'frontend/postcss.config.js', 'frontend/public', 'frontend/scripts', 'frontend/src',
    'backend/package.json', 'backend/server.js', 'backend/src',
    'backend/scripts/bootstrap-url.mjs', 'docker-entrypoint.sh'
  ]) {
    assert.ok(fs.existsSync(path.join(repoRoot, rel)), rel);
  }
  const ignore = read('.dockerignore').split(/\r?\n/);
  const firstPattern = ignore.find((line) => line && !line.startsWith('#'));
  assert.equal(firstPattern, '**', 'contexto começa fechado (allowlist)');
  for (const pattern of [
    '!docker-entrypoint.sh', '!frontend/src/**', '!backend/src/**',
    '!backend/scripts/bootstrap-url.mjs', '**/.env', '**/*.sqlite', '**/*.csv'
  ]) {
    assert.ok(ignore.includes(pattern), pattern);
  }
  assert.equal(ignore.some((line) => line.startsWith('!') && line.includes('.env')), false);
});

test('flatten idempotente: segunda corrida igual, .rpm incluído, sums regenerados', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-flatten-'));
  try {
    const dist = path.join(dir, 'dist');
    const write = (rel, content) => {
      const full = path.join(dist, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content);
    };
    write('rpm/FinancasApp-1.1.4-1.x86_64.rpm', 'rpm');
    write('deb/FinancasApp_1.1.4_amd64.deb', 'deb');
    write('linux/financas-app-v1.1.4-linux-x64-portable.tar.gz', 'tar');
    write('velho/SHA256SUMS.txt', 'lixo de corrida anterior');
    const first = flattenRelease(dist, { version: '1.1.4' });
    const sumsFirst = fs.readFileSync(path.join(dist, 'SHA256SUMS.txt'), 'utf-8');
    const second = flattenRelease(dist, { version: '1.1.4' });
    assert.deepEqual(second, first);
    assert.equal(fs.readFileSync(path.join(dist, 'SHA256SUMS.txt'), 'utf-8'), sumsFirst);
    assert.ok(first.includes('financas-app-v1.1.4-linux-x64-desktop.rpm'));
    assert.ok(first.includes('financas-app-v1.1.4-linux-x64-portable.tar.gz'));
    assert.ok(fs.readdirSync(dist, { withFileTypes: true }).every((e) => e.isFile()));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('publish-release idempotente: cria uma vez, rerun faz upload --clobber', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-publish-'));
  try {
    fs.writeFileSync(path.join(dir, 'app.apk'), 'apk');
    fs.writeFileSync(path.join(dir, 'SHA256SUMS.txt'), 'sums');
    const calls = [];
    let exists = false;
    const run = (command, args) => {
      calls.push([command, ...args]);
      if (args[1] === 'view') {
        return exists
          ? { status: 0, stdout: '{"assets":[{"name":"app.apk"},{"name":"obsoleto.apk"}]}', stderr: '' }
          : { status: 1, stdout: '', stderr: 'release not found' };
      }
      if (args[1] === 'create') exists = true;
      return { status: 0, stdout: '', stderr: '' };
    };
    const first = publishRelease({ tag: 'v1.1.4', dir, repo: 'o/r', run });
    assert.equal(first.action, 'created');
    const second = publishRelease({ tag: 'v1.1.4', dir, repo: 'o/r', run });
    assert.equal(second.action, 'uploaded');
    const upload = calls.find((c) => c[2] === 'upload');
    assert.ok(upload.includes('--clobber'));
    assert.ok(calls.some((c) => c[2] === 'delete-asset' && c.includes('obsoleto.apk')));
    // Erro de auth no view não tenta criar às cegas.
    assert.throws(
      () => publishRelease({ tag: 'v1.1.4', dir, repo: 'o/r', run: () => ({ status: 1, stdout: '', stderr: 'HTTP 401' }) }),
      /não é "release inexistente"/
    );
    // Sem SHA256SUMS não publica.
    const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-publish-bare-'));
    fs.writeFileSync(path.join(bare, 'app.apk'), 'apk');
    assert.throws(() => publishRelease({ tag: 'v1.1.4', dir: bare, run }), /SHA256SUMS/);
    fs.rmSync(bare, { recursive: true, force: true });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('packaging workflows: latest só tag, .rpm, npm ci, docker-build no CI', () => {
  const publish = publishWorkflow();
  assert.match(publish, /type=raw,value=latest,enable=\$\{\{ github\.ref_type == 'tag' \}\}/);
  assert.doesNotMatch(publish, /is_default_branch/);

  const release = releaseWorkflow();
  assert.match(release, /bundle\/\*\*\/\*\.rpm/);
  assert.match(release, /patchelf rpm/);
  assert.match(release, /npm ci --prefix apps\/desktop/);
  assert.doesNotMatch(release, /assembleDebug/);
  assert.doesNotMatch(release, /npm install --prefix apps\//);
  assert.match(release, /node scripts\/flatten-release\.mjs dist/);
  assert.match(release, /node scripts\/publish-release\.mjs "\$GITHUB_REF_NAME" dist/);
  assert.doesNotMatch(release, /gh release create/);

  const ci = ciWorkflow();
  assert.match(ci, /^ {2}docker-build:$/m);
  assert.match(ci, /docker build -t financas-app:ci \./);
  assert.match(ci, /\/api\/health/);
  // Smoke Docker bate também em / (shell SPA), não só na API.
  assert.match(ci, /curl -fsS http:\/\/127\.0\.0\.1:3001\/ \| grep 'id="app"' > \/dev\/null/);
  // Gate de auditoria de dependências nos dois lados (high+).
  assert.equal((ci.match(/npm audit --audit-level=high/g) || []).length, 2);
  assert.doesNotMatch(ci, /git ls-files \| grep/);
});
