// Builder partilhado dos bundles portáteis (Windows/Linux/macOS).
// Dados do utilizador vivem sempre fora da pasta do programa; o bundle só
// traz código, frontend compilado e o runtime Node 24 verificado.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  assertBundleClean,
  copyAllowlisted,
  isAllowedBackendRel,
  isAllowedFrontendDistRel
} from '../packaging-guard.mjs';

// Constants
export const PINNED_NODE_VERSION = 'v24.22.1';
export const TARGETS = {
  win32: { os: 'windows', arch: 'x64', nodeArchive: `node-${PINNED_NODE_VERSION}-win-x64.zip`, prebuild: 'win32-x64.node' },
  linux: { os: 'linux', arch: 'x64', nodeArchive: `node-${PINNED_NODE_VERSION}-linux-x64.tar.gz`, prebuild: 'linux-x64.node' },
  darwin: { os: 'macos', arch: 'arm64', nodeArchive: `node-${PINNED_NODE_VERSION}-darwin-arm64.tar.gz`, prebuild: 'darwin-arm64.node' }
};

// Helper Methods
export function assertNativeTarget(platform, arch, hostPlatform = process.platform, hostArch = process.arch) {
  // Barreira 1: nunca empacotar para outro SO/arch a partir deste runner.
  const target = TARGETS[platform];
  if (!target || target.arch !== arch) throw new Error(`Alvo portátil não suportado: ${platform}/${arch}`);
  if (hostPlatform !== platform || hostArch !== arch) {
    throw new Error(`Cross-packaging bloqueado: alvo ${platform}/${arch}, runner ${hostPlatform}/${hostArch}. Usa o runner nativo.`);
  }
  return target;
}

export function inspectNativeBinary(buffer) {
  // Barreira 2: cabeçalho binário em JS puro (ELF/Mach-O/PE).
  if (buffer.length >= 20 && buffer[0] === 0x7f && buffer.toString('ascii', 1, 4) === 'ELF') {
    return { format: 'elf', arch: buffer.readUInt16LE(18) === 62 ? 'x64' : 'other' };
  }
  if (buffer.length >= 8) {
    const magic = buffer.readUInt32BE(0);
    if (magic === 0xfeedfacf || magic === 0xcffaedfe) {
      const cpu = magic === 0xfeedfacf ? buffer.readUInt32BE(4) : buffer.readUInt32LE(4);
      return { format: 'mach-o', arch: cpu === 0x0100000c ? 'arm64' : 'other' };
    }
  }
  if (buffer.length >= 64 && buffer.toString('ascii', 0, 2) === 'MZ') {
    const pe = buffer.readUInt32LE(0x3c);
    if (buffer.toString('ascii', pe, pe + 4) === 'PE\0\0') {
      return { format: 'pe', arch: buffer.readUInt16LE(pe + 4) === 0x8664 ? 'x64' : 'other' };
    }
  }
  return { format: 'unknown', arch: 'other' };
}

const EXPECTED_HEADER = { win32: ['pe', 'x64'], linux: ['elf', 'x64'], darwin: ['mach-o', 'arm64'] };

export function assertNativeHeader(platform, buffer) {
  const [format, arch] = EXPECTED_HEADER[platform];
  const found = inspectNativeBinary(buffer);
  if (found.format !== format || found.arch !== arch) {
    throw new Error(`better_sqlite3.node incompatível com ${platform}: esperado ${format}/${arch}, encontrado ${found.format}/${found.arch}.`);
  }
  return found;
}

export function dataDirShell(platform) {
  if (platform === 'linux') return '${XDG_DATA_HOME:-$HOME/.local/share}/financas-app';
  if (platform === 'darwin') return '$HOME/Library/Application Support/financas-app';
  return '%APPDATA%\\FinancasApp';
}

export function posixLauncher(platform) {
  const opener = platform === 'darwin' ? 'open' : 'xdg-open';
  return [
    '#!/bin/sh',
    'set -eu',
    'SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)',
    `DATA_DIR="${dataDirShell(platform)}"`,
    'umask 077',
    'mkdir -p "$DATA_DIR"',
    'chmod 700 "$DATA_DIR" 2>/dev/null || true',
    'export HOST=127.0.0.1',
    'export PORT="${PORT:-3001}"',
    'export DB_PATH="$DATA_DIR/financas.sqlite"',
    'export STATIC_DIR="$SCRIPT_DIR/frontend-dist"',
    'export CORS_ORIGIN="http://localhost:$PORT"',
    'NODE="$SCRIPT_DIR/node/bin/node"',
    'health() { "$NODE" -e "fetch(process.argv[1]).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" "http://127.0.0.1:$PORT/api/health"; }',
    'if ! health; then',
    '  nohup "$NODE" "$SCRIPT_DIR/backend/server.js" >>"$DATA_DIR/server.log" 2>&1 &',
    '  i=0; while [ $i -lt 60 ]; do health && break; i=$((i+1)); sleep 0.5; done',
    '  health || { echo "A app não arrancou. Vê $DATA_DIR/server.log" >&2; exit 1; }',
    'fi',
    'BOOT_URL=$("$NODE" "$SCRIPT_DIR/backend/scripts/bootstrap-url.mjs")',
    'if [ "${FINANCAS_NO_OPEN:-}" = "1" ]; then echo "$BOOT_URL"; else ' + opener + ' "$BOOT_URL" >/dev/null 2>&1 || echo "$BOOT_URL"; fi',
    ''
  ].join('\n');
}

export function linuxDesktopEntry() {
  return [
    '[Desktop Entry]', 'Type=Application', 'Name=FinançasApp',
    'Comment=Gestão financeira pessoal local', 'Terminal=false',
    'Exec=sh -c \'exec "$(dirname "%k")/Abrir-Financas.sh"\'',
    'Categories=Office;Finance;', ''
  ].join('\n');
}

async function downloadVerifiedNode(target, cacheDir) {
  // Download pinado + SHA-256 contra o SHASUMS256.txt oficial.
  fs.mkdirSync(cacheDir, { recursive: true });
  const archivePath = path.join(cacheDir, target.nodeArchive);
  const base = `https://nodejs.org/dist/${PINNED_NODE_VERSION}`;
  const sums = await (await fetch(`${base}/SHASUMS256.txt`)).text();
  const line = sums.split('\n').find((l) => l.trim().endsWith(`  ${target.nodeArchive}`) || l.trim().endsWith(` ${target.nodeArchive}`));
  if (!line) throw new Error(`SHASUMS256.txt sem entrada para ${target.nodeArchive}`);
  const expected = line.trim().split(/\s+/)[0];
  if (!fs.existsSync(archivePath)) {
    const res = await fetch(`${base}/${target.nodeArchive}`);
    if (!res.ok) throw new Error(`Download do Node falhou: HTTP ${res.status}`);
    fs.writeFileSync(archivePath, Buffer.from(await res.arrayBuffer()));
  }
  const actual = crypto.createHash('sha256').update(fs.readFileSync(archivePath)).digest('hex');
  if (actual !== expected) throw new Error(`SHA-256 do Node não confere (${target.nodeArchive}). Download rejeitado.`);
  const extractDir = path.join(cacheDir, `extract-${target.os}`);
  fs.rmSync(extractDir, { recursive: true, force: true });
  fs.mkdirSync(extractDir, { recursive: true });
  const tar = spawnSync('tar', ['-xf', archivePath, '-C', extractDir, '--strip-components=1'], { encoding: 'utf8' });
  if (tar.status !== 0) throw new Error(`Extrair Node falhou: ${tar.stderr || tar.stdout}`);
  return extractDir;
}

function pruneForeignPrebuilds(backendDir, keep) {
  // Só o binário do alvo entra no bundle; os outros SOs ficam de fora.
  const dir = path.join(backendDir, 'node_modules', 'better-sqlite3', 'prebuilds');
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    if (name !== keep) fs.rmSync(path.join(dir, name), { force: true });
  }
}

function smokeNative(nodeBinary, backendDir) {
  // Barreira 3: o Node embutido abre o better-sqlite3 real em :memory:.
  const script = "const D=require('better-sqlite3');const db=new D(':memory:');"
    + "const r=db.prepare('SELECT 1 AS ok').get();if(r.ok!==1)process.exit(2);db.close();";
  const run = spawnSync(nodeBinary, ['-e', script], { cwd: backendDir, encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`Smoke better-sqlite3 com Node embutido falhou: ${run.stderr || run.stdout}`);
}

function reportExcluded(label, result) {
  for (const item of result.excludedForbidden.slice(0, 20)) {
    console.warn(`[packaging] excluído (${label}): ${item.path} — ${item.reason}`);
  }
}

// Main Logic
export async function buildPortableBundle({
  root, platform, arch, outDir, frontendDistDir = path.join(root, 'frontend', 'dist'),
  nodeBinary = process.env.FINANCAS_NODE_BINARY || null, makeArchive = platform !== 'win32'
}) {
  const target = assertNativeTarget(platform, arch);
  if (!fs.existsSync(path.join(frontendDistDir, 'index.html'))) {
    throw new Error('frontend/dist em falta: corre `npm run build` primeiro.');
  }
  if (!fs.existsSync(path.join(root, 'backend', 'node_modules'))) {
    throw new Error('backend/node_modules em falta: corre `npm ci --prefix backend` primeiro.');
  }
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const backendResult = copyAllowlisted({
    from: path.join(root, 'backend'), to: path.join(outDir, 'backend'),
    allow: isAllowedBackendRel, prefix: 'backend'
  });
  reportExcluded('backend', backendResult);
  const distResult = copyAllowlisted({
    from: frontendDistDir, to: path.join(outDir, 'frontend-dist'),
    allow: isAllowedFrontendDistRel, prefix: 'frontend-dist'
  });
  reportExcluded('frontend-dist', distResult);
  pruneForeignPrebuilds(path.join(outDir, 'backend'), target.prebuild);
  const prebuildPath = path.join(outDir, 'backend', 'node_modules', 'better-sqlite3', 'prebuilds', target.prebuild);
  if (!fs.existsSync(prebuildPath)) throw new Error(`Prebuild ${target.prebuild} em falta no bundle.`);
  assertNativeHeader(platform, fs.readFileSync(prebuildPath));

  // Runtime Node: binário indicado (testes) ou download pinado verificado.
  let bundledNode;
  if (platform === 'win32') {
    bundledNode = path.join(outDir, 'node.exe');
    if (nodeBinary) fs.copyFileSync(nodeBinary, bundledNode);
    else {
      const extracted = await downloadVerifiedNode(target, path.join(os.tmpdir(), 'financas-node-cache'));
      fs.copyFileSync(path.join(extracted, 'node.exe'), bundledNode);
    }
  } else {
    const binDir = path.join(outDir, 'node', 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    bundledNode = path.join(binDir, 'node');
    if (nodeBinary) fs.copyFileSync(nodeBinary, bundledNode);
    else {
      const extracted = await downloadVerifiedNode(target, path.join(os.tmpdir(), 'financas-node-cache'));
      fs.copyFileSync(path.join(extracted, 'bin', 'node'), bundledNode);
      const nodeLicense = path.join(extracted, 'LICENSE');
      if (fs.existsSync(nodeLicense)) fs.copyFileSync(nodeLicense, path.join(outDir, 'node', 'LICENSE'));
    }
    fs.chmodSync(bundledNode, 0o755);
  }
  smokeNative(bundledNode, path.join(outDir, 'backend'));
  fs.copyFileSync(path.join(root, 'LICENSE'), path.join(outDir, 'LICENSE'));

  const topLevel = new Set(['backend', 'frontend-dist', 'LICENSE']);
  const required = ['backend/server.js', 'backend/scripts/bootstrap-url.mjs', 'frontend-dist/index.html'];
  if (platform === 'win32') {
    topLevel.add('node.exe'); topLevel.add('Financas.bat'); topLevel.add('LEIA-ME.txt');
    required.push('node.exe', 'Financas.bat');
    fs.writeFileSync(path.join(outDir, 'Financas.bat'), windowsLauncher());
    fs.writeFileSync(path.join(outDir, 'LEIA-ME.txt'), windowsReadme());
  } else {
    const launcher = platform === 'darwin' ? 'Abrir-Financas.command' : 'Abrir-Financas.sh';
    topLevel.add('node'); topLevel.add(launcher); topLevel.add('LEIA-ME.txt');
    required.push('node/bin/node', launcher);
    fs.writeFileSync(path.join(outDir, launcher), posixLauncher(platform), { mode: 0o755 });
    fs.chmodSync(path.join(outDir, launcher), 0o755);
    if (platform === 'linux') {
      topLevel.add('Abrir-Financas.desktop');
      fs.writeFileSync(path.join(outDir, 'Abrir-Financas.desktop'), linuxDesktopEntry(), { mode: 0o755 });
    }
    fs.writeFileSync(path.join(outDir, 'LEIA-ME.txt'), posixReadme(platform, launcher));
  }

  try {
    assertBundleClean(outDir, { topLevel, required });
  } catch (error) {
    fs.rmSync(outDir, { recursive: true, force: true });
    throw error;
  }

  let archivePath = null;
  if (makeArchive) {
    const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
    const artifacts = path.join(root, 'dist-artifacts');
    fs.mkdirSync(artifacts, { recursive: true });
    archivePath = path.join(artifacts, `financas-app-v${version}-${target.os}-${target.arch}-portable.tar.gz`);
    const tar = spawnSync('tar', ['-czf', archivePath, '-C', path.dirname(outDir), path.basename(outDir)], { encoding: 'utf8' });
    if (tar.status !== 0) throw new Error(`Criar .tar.gz falhou: ${tar.stderr || tar.stdout}`);
  }
  return { outDir, archivePath, backendFiles: backendResult.copied.length, frontendFiles: distResult.copied.length };
}

function windowsLauncher() {
  return [
    '@echo off', 'setlocal',
    'set "APPDATA_DIR=%APPDATA%\\FinancasApp"',
    'if not exist "%APPDATA_DIR%" mkdir "%APPDATA_DIR%"',
    'rem ACL: só o utilizador atual (equivalente Windows a 0700/0600)',
    'icacls "%APPDATA_DIR%" /inheritance:r /grant:r "%USERNAME%:(OI)(CI)F" >nul 2>&1',
    'set "HOST=127.0.0.1"', 'set "PORT=3001"',
    'set "DB_PATH=%APPDATA_DIR%\\financas.sqlite"',
    'set "STATIC_DIR=%~dp0frontend-dist"',
    'set "CORS_ORIGIN=http://localhost:3001"',
    'start /b "" "%~dp0node.exe" "%~dp0backend\\server.js"',
    'timeout /t 2 /nobreak >nul',
    'for /f "delims=" %%U in (\'"%~dp0node.exe" "%~dp0backend\\scripts\\bootstrap-url.mjs"\') do set "BOOT_URL=%%U"',
    'start "" "%BOOT_URL%"', 'pause', ''
  ].join('\r\n');
}

function windowsReadme() {
  return [
    'FinançasApp portátil',
    '1. Extrai o zip para uma pasta tua (ex.: Documentos\\FinancasApp).',
    '2. Duplo clique em Financas.bat. Abre a app já com sessão (código de uso único).',
    '3. Os dados ficam em %APPDATA%\\FinancasApp\\financas.sqlite',
    '   (atualizar = substituir esta pasta; os dados não são tocados).',
    'Se o Smart App Control bloquear o arranque, usa a via Docker',
    '(README, secção Docker) — não desligues o Smart App Control.', ''
  ].join('\r\n');
}

function posixReadme(platform, launcher) {
  const dataDir = platform === 'darwin'
    ? '~/Library/Application Support/financas-app'
    : '${XDG_DATA_HOME:-~/.local/share}/financas-app';
  const lines = [
    'FinançasApp portátil',
    '1. Extrai o .tar.gz para uma pasta tua.',
    `2. Duplo clique em ${launcher}. Abre a app já com sessão (código de uso único).`,
    `3. Os dados ficam em ${dataDir}`,
    '   (atualizar = substituir esta pasta; os dados não são tocados).'
  ];
  if (platform === 'darwin') {
    lines.push('Se o Gatekeeper avisar: Definições do Sistema → Privacidade e',
      'Segurança → Abrir mesmo assim. O build não é assinado (sem certificado pago).');
  }
  lines.push('');
  return lines.join('\n');
}
