// Packaging: allowlist/denylist do bundle, ignores ** e gate de publish GHCR.
// Não toca em dados reais: fixtures em diretórios temporários.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  assertBundleClean,
  copyAllowlisted,
  forbiddenReason,
  isAllowedBackendRel,
  isAllowedFrontendDistRel,
  scanBundle
} from '../../scripts/packaging-guard.mjs';

// fileURLToPath trata de D:\ no Windows; URL.pathname daria /D:/... e path.resolve duplicava a drive.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('denylist apanha segredos/dados em qualquer profundidade', () => {
  const forbidden = [
    '.env', 'backend/.env', 'a/b/c/.env.production', 'backend/.env.example',
    'data/backup.key', 'a/b/backup.key', 'x/instance.secret',
    'x/auth-settings.json', 'x/financas-kit-recuperacao.json',
    'data/financas.sqlite', 'a/financas.sqlite-wal', 'a/financas.sqlite-shm',
    'a/financas.sqlite-journal', 'a/x.db', 'a/x.db-wal', 'a/x.db-shm',
    'data/backups/pre-restore-1.sqlite.enc', 'a/backup.enc',
    'data/financas.sqlite.vault', 'data/financas.sqlite.vault.prev',
    'data/financas.sqlite.pre-vault.bak', 'backups/qualquer.txt',
    'uploads/extrato.txt', 'imports/extrato.csv', 'a/extrato.xlsx',
    'a/extrato.xls', 'a/extrato.ofx', 'a/extrato.qif', 'a/extrato.pdf',
    'a/backup.zip', 'a/chave.pem', 'BACKEND/DATA/FINANCAS.SQLITE',
    'backend/src/data/pessoal.json', 'backend/src/backups/notas.txt',
    'backend/src/imports/extrato.csv', 'imports/parser.js'
  ];
  for (const rel of forbidden) {
    assert.notEqual(forbiddenReason(rel), null, rel);
  }
  const allowed = [
    'backend/server.js', 'backend/src/services/backupService.js',
    'backend/src/utils/vaultCrypto.js', 'frontend-dist/assets/imports-abc123.js',
    'backend/node_modules/xlsx/package.json', 'LEIA-ME.txt', 'LICENSE',
    'backend/node_modules/pkg/LICENSE.txt', 'frontend-dist/index.html',
    'backend/src/imports/parser.js', 'backend/src/components/imports/parser.js'
  ];
  for (const rel of allowed) {
    assert.equal(forbiddenReason(rel), null, rel);
  }
});

test('allowlist backend/frontend-dist só deixa runtime e assets web', () => {
  assert.equal(isAllowedBackendRel('server.js'), true);
  assert.equal(isAllowedBackendRel('src/app.js'), true);
  assert.equal(isAllowedBackendRel('src/db/schema.sql'), true);
  assert.equal(isAllowedBackendRel('scripts/bootstrap-url.mjs'), true);
  assert.equal(isAllowedBackendRel('node_modules/express/index.js'), true);
  assert.equal(isAllowedBackendRel('node_modules/.bin/mime'), false);
  assert.equal(isAllowedBackendRel('tests/core.test.js'), false);
  assert.equal(isAllowedBackendRel('.env.example'), false);
  assert.equal(isAllowedBackendRel('scripts/outro.mjs'), false);
  assert.equal(isAllowedBackendRel('src/notas.txt'), false);

  assert.equal(isAllowedFrontendDistRel('index.html'), true);
  assert.equal(isAllowedFrontendDistRel('assets/app-abc.js'), true);
  assert.equal(isAllowedFrontendDistRel('icons/icon-192.png'), true);
  assert.equal(isAllowedFrontendDistRel('manifest.webmanifest'), true);
  assert.equal(isAllowedFrontendDistRel('extrato.csv'), false);
  assert.equal(isAllowedFrontendDistRel('nota.txt'), false);
});

function writeFixture(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
}

test('cópia allowlisted exclui segredos plantados e scan final fica limpo', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-pkg-'));
  try {
    const src = path.join(dir, 'backend');
    const dest = path.join(dir, 'bundle-backend');
    writeFixture(src, {
      'server.js': '// server',
      'package.json': '{}',
      '.env': 'API_TOKEN=segredo',
      '.env.example': 'API_TOKEN=',
      'backup.key': 'chave',
      'instance.secret': 'segredo',
      'auth-settings.json': '{}',
      'src/app.js': '// app',
      'src/db/schema.sql': 'create table x;',
      'src/evil.sqlite': 'bd',
      'src/components/imports/parser.js': '// código imports',
      'data/financas.sqlite': 'bd',
      'data/financas.sqlite-wal': 'wal',
      'data/backups/pre.sqlite.enc': 'backup',
      'data/financas.sqlite.vault': 'cofre',
      'extrato.csv': 'extrato',
      'tests/core.test.js': '// teste',
      'scripts/bootstrap-url.mjs': '// bootstrap',
      'scripts/outro.mjs': '// outro',
      'node_modules/pkg/index.js': '// pkg',
      'node_modules/pkg/LICENSE.txt': 'MIT',
      'node_modules/pkg/extrato.pdf': 'extrato'
    });
    fs.mkdirSync(path.join(src, 'node_modules/.bin'), { recursive: true });
    fs.symlinkSync('../pkg/index.js', path.join(src, 'node_modules/.bin/pkg'));

    const result = copyAllowlisted({
      from: src, to: dest, allow: isAllowedBackendRel, prefix: 'backend'
    });
    assert.deepEqual(result.copied.sort(), [
      'backend/node_modules/pkg/LICENSE.txt',
      'backend/node_modules/pkg/index.js',
      'backend/package.json',
      'backend/scripts/bootstrap-url.mjs',
      'backend/server.js',
      'backend/src/app.js',
      'backend/src/components/imports/parser.js',
      'backend/src/db/schema.sql'
    ]);
    const excluded = result.excludedForbidden.map((item) => item.path);
    for (const rel of [
      'backend/.env', 'backend/.env.example', 'backend/backup.key',
      'backend/instance.secret', 'backend/auth-settings.json',
      'backend/src/evil.sqlite', 'backend/data/financas.sqlite',
      'backend/data/financas.sqlite-wal', 'backend/data/backups/pre.sqlite.enc',
      'backend/data/financas.sqlite.vault', 'backend/extrato.csv',
      'backend/node_modules/pkg/extrato.pdf'
    ]) {
      assert.ok(excluded.includes(rel), rel);
      assert.equal(fs.existsSync(path.join(dest, rel.replace('backend/', ''))), false, rel);
    }
    assert.deepEqual(scanBundle(dest), []);
    assert.doesNotThrow(() => assertBundleClean(dest, {
      required: ['server.js', 'scripts/bootstrap-url.mjs']
    }));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('scan final falha com contaminação plantada, symlink e topo fora da allowlist', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-scan-'));
  try {
    writeFixture(dir, {
      'backend/server.js': '// server',
      'frontend-dist/index.html': '<h1>x</h1>',
      'Financas.bat': '@echo off',
      'backend/data/financas.sqlite': 'bd',
      'backend/src/.env': 'segredo',
      'solto.csv': 'extrato'
    });
    fs.symlinkSync('/etc/hostname', path.join(dir, 'backend/src/link.js'));
    const violations = scanBundle(dir, {
      topLevel: new Set(['backend', 'frontend-dist', 'Financas.bat']),
      required: ['backend/server.js', 'frontend-dist/index.html', 'node.exe']
    });
    const paths = violations.map((v) => v.path);
    assert.ok(paths.includes('backend/data/'), paths.join(','));
    assert.ok(paths.includes('backend/src/.env'), paths.join(','));
    assert.ok(paths.includes('backend/src/link.js'), paths.join(','));
    assert.ok(paths.includes('solto.csv'), paths.join(','));
    assert.ok(paths.includes('node.exe'), paths.join(','));
    assert.throws(() => assertBundleClean(dir), /Bundle contaminado/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('.gitignore ** bloqueia dados sem esconder código imports', (t) => {
  const probe = spawnSync('git', ['--version'], { encoding: 'utf-8' });
  if (probe.status !== 0) return t.skip('git indisponível');
  const ignored = (rel) => {
    // git espera separadores / mesmo no Windows; status >1 é erro, não "não ignorado".
    const result = spawnSync(
      'git', ['check-ignore', '-q', '--no-index', rel.replaceAll('\\', '/')],
      { cwd: repoRoot, encoding: 'utf-8' }
    );
    assert.ok(result.status === 0 || result.status === 1, `${rel}: ${result.stderr}`);
    return result.status === 0;
  };
  for (const rel of [
    'backend/.env', 'a/b/.env.production', 'a/b/backup.key',
    'a/b/instance.secret', 'a/b/auth-settings.json', 'a/b/financas.sqlite',
    'a/b/financas.sqlite-wal', 'a/b/financas.sqlite-shm', 'a/b/x.db',
    'a/b/financas.sqlite.vault', 'a/b/financas.sqlite.vault.prev',
    'a/b/financas.sqlite.pre-vault.bak', 'data/backups/x.enc',
    'backend/data/notas.txt', 'uploads/extrato.txt', 'imports/extrato.csv',
    'a/extrato.xlsx', 'a/extrato.ofx', 'a/extrato.pdf',
    'frontend/src/components/imports/extrato.csv'
  ]) {
    assert.equal(ignored(rel), true, rel);
  }
  for (const rel of [
    'frontend/src/components/imports/StatementUploadCard.vue',
    'backend/src/imports/parser.js', 'backend/.env.example', '.env.example',
    'backend/src/app.js', 'frontend/src/App.vue'
  ]) {
    assert.equal(ignored(rel), false, rel);
  }
});

test('.dockerignore allowlist ** com denylist de segunda camada e código imports', () => {
  const content = fs.readFileSync(path.join(repoRoot, '.dockerignore'), 'utf-8');
  for (const pattern of [
    '**/.env', '**/.env.*', '**/backup.key', '**/instance.secret',
    '**/auth-settings.json', '**/*.sqlite', '**/*.sqlite-wal', '**/*.sqlite-shm',
    '**/*.db', '**/*.vault', '**/*.vault.prev', '**/*.pre-vault.bak',
    '**/data/**', '**/backups/**', '**/uploads/**', '**/imports/**',
    '!frontend/src/components/imports/**', '**/*.csv', '**/*.xlsx', '**/*.pdf'
  ]) {
    assert.ok(content.split(/\r?\n/).includes(pattern), pattern);
  }
  // Sem negação do .env.example no contexto Docker (COPY backend/ levá-lo-ia).
  assert.equal(content.includes('!.env.example'), false);
  assert.equal(content.includes('!**/.env.example'), false);
});

test('publish GHCR: gate antes do push, digest antes das tags', () => {
  const activeWorkflow = fs.readFileSync(
    path.join(repoRoot, '.github/workflows/publish-image.yml'), 'utf-8'
  );
  // A cópia em packaging/security é a versão preparada para o David mover
  // para .github/workflows (a integração não tem essa permissão): pode
  // divergir do ativo e é ela que tem de cumprir os invariantes abaixo.
  const packagingCopy = path.join(repoRoot, 'packaging/security/publish-image.yml');
  const workflow = fs.existsSync(packagingCopy)
    ? fs.readFileSync(packagingCopy, 'utf-8')
    : activeWorkflow;

  // Gate: verify com testes/build/scan e publish dependente dele.
  assert.match(workflow, /needs: verify/);
  const verifyAt = workflow.indexOf('verify:');
  const publishAt = workflow.indexOf('publish:');
  const verifyBlock = workflow.slice(verifyAt, publishAt);
  assert.match(verifyBlock, /npm test/);
  assert.match(verifyBlock, /npm run build/);
  // O gate corre em Ubuntu: o scan empacota o bundle Linux nativo. Pedir o
  // bundle Windows aqui rebenta na barreira anti cross-packaging (foi o que
  // partiu a publicação GHCR a partir dos bundles Linux/macOS).
  assert.match(verifyBlock, /runs-on: ubuntu-latest/);
  assert.match(verifyBlock, /package-linux\.mjs/);
  assert.equal(verifyBlock.includes('package-windows.mjs'), false);
  assert.equal(verifyBlock.includes('packages: write'), false);

  // Push só por digest, sem tags nesse passo.
  const buildAt = workflow.indexOf('push-by-digest=true');
  const attestAt = workflow.indexOf('attest-build-provenance');
  const signAt = workflow.indexOf('cosign sign');
  const cosignVerifyAt = workflow.indexOf('cosign verify');
  const promoteAt = workflow.indexOf('imagetools create');
  assert.ok(buildAt > publishAt, 'push só no job publish');
  const buildBlock = workflow.slice(workflow.indexOf('Build e push por digest'), attestAt);
  assert.doesNotMatch(buildBlock, /^\s+tags:/m);
  assert.match(buildBlock, /name-canonical=true,push=true/);

  // Ordem obrigatória: digest -> attestation -> sign -> verify -> tags/latest.
  assert.ok(buildAt < attestAt, 'attestation depois do push por digest');
  assert.ok(attestAt < signAt, 'Cosign depois da attestation');
  assert.ok(signAt < cosignVerifyAt, 'verificação depois de assinar');
  assert.ok(cosignVerifyAt < promoteAt, 'tags só depois de assinatura verificada');
  assert.match(workflow, /cancel-in-progress: false/);
});
