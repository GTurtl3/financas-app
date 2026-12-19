// Monta um bundle portátil: runtime Node + backend + frontend compilado.
// Uso (CI Windows ou local): npm run build && node scripts/package-windows.mjs
// Saída: dist-windows/FinancasApp/ com launcher; zipar e distribuir.
// NOTA Smart App Control: node.exe oficial é assinado, mas o módulo nativo
// better-sqlite3 (.node) não é — o SAC pode bloqueá-lo. Ver
// docs/instalador-windows.md. Docker continua a via garantida.
//
// Segurança: cópia por allowlist + denylist (scripts/packaging-guard.mjs) e
// scan final. Se .env/BD/WAL/SHM/backups/backup.key/instance.secret/
// auth-settings.json/Cofre/extratos entrarem no bundle, o packaging falha e
// o bundle é apagado — nunca fica um zip contaminado pronto a distribuir.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertBundleClean,
  copyAllowlisted,
  isAllowedBackendRel,
  isAllowedFrontendDistRel
} from './packaging-guard.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist-windows', 'FinancasApp');
const dist = path.join(root, 'frontend', 'dist');
if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('frontend/dist em falta: corre `npm run build` primeiro.');
  process.exit(1);
}
if (!fs.existsSync(path.join(root, 'backend', 'node_modules'))) {
  console.error('backend/node_modules em falta: corre `npm ci --prefix backend` primeiro.');
  process.exit(1);
}
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

function reportExcluded(label, result) {
  // Só nomes, nunca conteúdo. Lista limitada para não inundar o log.
  const shown = result.excludedForbidden.slice(0, 20);
  for (const item of shown) {
    console.warn(`[packaging] excluído (${label}): ${item.path} — ${item.reason}`);
  }
  if (result.excludedForbidden.length > shown.length) {
    console.warn(`[packaging] … e mais ${result.excludedForbidden.length - shown.length} ficheiros proibidos excluídos (${label}).`);
  }
}

// Backend (código + dependências de produção já instaladas), por allowlist:
// server.js, package*.json, scripts/bootstrap-url.mjs, src/** (código) e
// node_modules/** (sem .bin). Testes, .env*, dados e segredos ficam de fora.
const backendResult = copyAllowlisted({
  from: path.join(root, 'backend'),
  to: path.join(out, 'backend'),
  allow: isAllowedBackendRel,
  prefix: 'backend'
});
reportExcluded('backend', backendResult);

// Frontend compilado: só assets web (html/js/css/imagens/manifest).
const distResult = copyAllowlisted({
  from: dist,
  to: path.join(out, 'frontend-dist'),
  allow: isAllowedFrontendDistRel,
  prefix: 'frontend-dist'
});
reportExcluded('frontend-dist', distResult);

// Runtime Node atual (no CI Windows é o node.exe oficial assinado) + licença.
const nodeName = process.platform === 'win32' ? 'node.exe' : 'node';
fs.copyFileSync(process.execPath, path.join(out, nodeName));
fs.copyFileSync(path.join(root, 'LICENSE'), path.join(out, 'LICENSE'));

// Launcher: BD em %APPDATA%\FinancasApp (sobrevive a updates/desinstalação),
// servidor só em loopback, abre o browser.
fs.writeFileSync(path.join(out, 'Financas.bat'), [
  '@echo off',
  'setlocal',
  'set "APPDATA_DIR=%APPDATA%\\FinancasApp"',
  'if not exist "%APPDATA_DIR%" mkdir "%APPDATA_DIR%"',
  'rem ACL: só o utilizador atual (equivalente Windows a 0700/0600)',
  'icacls "%APPDATA_DIR%" /inheritance:r /grant:r "%USERNAME%:(OI)(CI)F" >nul 2>&1',
  'set "HOST=127.0.0.1"',
  'set "PORT=3001"',
  'set "DB_PATH=%APPDATA_DIR%\\financas.sqlite"',
  'set "STATIC_DIR=%~dp0frontend-dist"',
  'set "CORS_ORIGIN=http://localhost:3001"',
  'start /b "" "%~dp0node.exe" "%~dp0backend\\server.js"',
  'timeout /t 2 /nobreak >nul',
  'for /f "delims=" %%U in (\'"%~dp0node.exe" "%~dp0backend\\scripts\\bootstrap-url.mjs"\') do set "BOOT_URL=%%U"',
  'start "" "%BOOT_URL%"',
  'pause',
  ''
].join('\r\n'));
fs.writeFileSync(path.join(out, 'LEIA-ME.txt'), [
  'FinançasApp portátil',
  '1. Extrai o zip para uma pasta tua (ex.: Documentos\\FinancasApp).',
  '2. Duplo clique em Financas.bat. Abre a app já com sessão (código de uso único).',
  '3. Os dados ficam em %APPDATA%\\FinancasApp\\financas.sqlite',
  '   (atualizar = substituir esta pasta; os dados não são tocados).',
  'Se o Smart App Control bloquear o arranque, usa a via Docker',
  '(README, secção Docker) — não desligues o Smart App Control.',
  ''
].join('\r\n'));

// Scan final: qualquer segredo/dado no bundle aborta e apaga a saída.
try {
  assertBundleClean(out, {
    topLevel: new Set(['backend', 'frontend-dist', nodeName, 'Financas.bat', 'LEIA-ME.txt', 'LICENSE']),
    required: ['backend/server.js', 'backend/scripts/bootstrap-url.mjs', 'frontend-dist/index.html', nodeName, 'Financas.bat']
  });
} catch (error) {
  fs.rmSync(out, { recursive: true, force: true });
  console.error(error.message);
  console.error('[packaging] Bundle apagado. Corrige a origem e volta a empacotar.');
  process.exit(1);
}
console.log(
  `Bundle criado em ${out} ` +
  `(backend: ${backendResult.copied.length} ficheiros, frontend-dist: ${distResult.copied.length}; ` +
  `proibidos excluídos: ${backendResult.excludedForbidden.length + distResult.excludedForbidden.length}; scan final limpo)`
);
