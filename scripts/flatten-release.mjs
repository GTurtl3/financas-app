// Achata os artefactos descarregados para a release e gera SHA256SUMS.txt.
//
// O download-artifact com merge-multiple mantém a estrutura interna de cada
// artefacto: o bundle Tauri chega como dist/appimage/*.AppImage, dist/deb/*.deb,
// dist/msi/*.msi, etc. Um `gh release create dist/*` tentava subir a pasta
// dist/appimage e rebentava ("read dist/appimage: is a directory").
// Aqui só ficam ficheiros na raiz de dist/, com colisões de nome recusadas,
// e os checksums cobrem exatamente esses ficheiros (sem o próprio SHA256SUMS).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

// --- Recolha ---
function collectFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...collectFiles(full));
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

function removeEmptyDirs(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const full = path.join(dir, entry.name);
    removeEmptyDirs(full);
    if (fs.readdirSync(full).length === 0) fs.rmdirSync(full);
  }
}

// Ferramentas do bundler Tauri que nunca são artefactos para o utilizador
// (na v1.1.4 foram publicadas por engano junto da app).
const BUNDLER_TOOLING = [/^linuxdeploy/i, /^appimagetool/i];
// Allowlist: só artefactos conhecidos vão para a release; qualquer outra
// coisa falha alto em vez de ser publicada por engano.
// v1.2.0: oficiais portáteis + Tauri secundário; APK debug FORA da release.
const ALLOWED_EXTENSIONS = ['.tar.gz', '.zip', '.msi', '.exe', '.dmg', '.appimage', '.deb', '.rpm'];
const STANDARD_NAME = /^financas-app-v\d+\.\d+\.\d+-(windows|linux|macos)-(x64|arm64)(-portable|-desktop)?\.(zip|tar\.gz|msi|exe|dmg|appimage|deb|rpm)$/;
// Renomeia artefactos legados (builders antigos) para o padrão oficial.
function standardName(name, version) {
  if (STANDARD_NAME.test(name)) return name;
  const lower = name.toLowerCase();
  if (lower === 'financasapp-windows-portable.zip') return `financas-app-v${version}-windows-x64-portable.zip`;
  const desktop = { '.msi': 'windows-x64', '.exe': 'windows-x64', '.dmg': 'macos-arm64', '.appimage': 'linux-x64', '.deb': 'linux-x64', '.rpm': 'linux-x64' };
  for (const [ext, target] of Object.entries(desktop)) {
    if (lower.endsWith(ext)) return `financas-app-v${version}-${target}-desktop${ext === '.appimage' ? '.AppImage' : ext}`;
  }
  return null;
}
function packageVersion() {
  try { return JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf-8')).version; }
  catch { return '0.0.0'; }
}

function removeBundlerTooling(dir) {
  for (const file of collectFiles(dir)) {
    if (BUNDLER_TOOLING.some((re) => re.test(path.basename(file)))) fs.rmSync(file);
  }
}

// Idempotente: um SHA256SUMS.txt de uma corrida anterior (na raiz ou
// aninhado num artefacto) é sempre apagado e regenerado no fim.
function removeStaleChecksums(dir) {
  for (const file of collectFiles(dir)) {
    if (path.basename(file) === 'SHA256SUMS.txt') fs.rmSync(file);
  }
}

// --- Public API ---
export function flattenRelease(dir, { version = packageVersion() } = {}) {
  const root = path.resolve(dir);
  if (!fs.existsSync(root)) throw new Error(`Pasta de artefactos não existe: ${root}`);
  removeBundlerTooling(root);
  removeStaleChecksums(root);
  const plan = new Map(); // destino -> origem (nomes padronizados)
  for (const file of collectFiles(root)) {
    const name = path.basename(file);
    if (!ALLOWED_EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext))) {
      throw new Error(`Artefacto inesperado na release: ${name}`);
    }
    const target = standardName(name, version);
    if (!target) throw new Error(`Nome fora do padrão financas-app-v<ver>-<os>-<arch>: ${name}`);
    if (plan.has(target)) throw new Error(`Colisão de nome na release: ${target} (${plan.get(target)} e ${file})`);
    plan.set(target, file);
  }
  for (const [target, file] of plan) {
    const dest = path.join(root, target);
    if (file !== dest) fs.renameSync(file, dest); // rename preserva +x do .tar.gz
  }
  removeEmptyDirs(root);
  const names = fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== 'SHA256SUMS.txt')
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : 1));
  if (names.length === 0) throw new Error(`Sem artefactos para publicar em ${root}`);
  const lines = names.map((name) => {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, name))).digest('hex');
    return `${hash}  ${name}`;
  });
  fs.writeFileSync(path.join(root, 'SHA256SUMS.txt'), `${lines.join('\n')}\n`);
  return [...names, 'SHA256SUMS.txt'];
}

// --- CLI ---
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const files = flattenRelease(process.argv[2] || 'dist');
    console.log(`Release achatada: ${files.length} ficheiros`);
    for (const file of files) console.log(`  ${file}`);
    console.log(fs.readFileSync(path.join(process.argv[2] || 'dist', 'SHA256SUMS.txt'), 'utf-8'));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
