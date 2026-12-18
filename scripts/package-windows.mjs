// Monta um bundle portátil: runtime Node + backend + frontend compilado.
// Uso (CI Windows ou local): npm run build && node scripts/package-windows.mjs
// Saída: dist-windows/FinancasApp/ com launcher; zipar e distribuir.
// NOTA Smart App Control: node.exe oficial é assinado, mas o módulo nativo
// better-sqlite3 (.node) não é — o SAC pode bloqueá-lo. Ver
// docs/instalador-windows.md. Docker continua a via garantida.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist-windows', 'FinancasApp');
const dist = path.join(root, 'frontend', 'dist');
if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('frontend/dist em falta: corre `npm run build` primeiro.');
  process.exit(1);
}
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

// Backend (código + dependências de produção já instaladas)
fs.cpSync(path.join(root, 'backend'), path.join(out, 'backend'), {
  recursive: true,
  filter: (src) => !src.includes(`${path.sep}tests${path.sep}`) && !src.endsWith('.sqlite')
});
fs.cpSync(dist, path.join(out, 'frontend-dist'), { recursive: true });

// Runtime Node atual (no CI Windows é o node.exe oficial assinado)
const nodeName = process.platform === 'win32' ? 'node.exe' : 'node';
fs.copyFileSync(process.execPath, path.join(out, nodeName));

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
console.log(`Bundle criado em ${out}`);
