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
const ALLOWED_EXTENSIONS = ['.zip', '.msi', '.exe', '.dmg', '.appimage', '.deb', '.rpm', '.apk'];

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
export function flattenRelease(dir) {
  const root = path.resolve(dir);
  if (!fs.existsSync(root)) throw new Error(`Pasta de artefactos não existe: ${root}`);
  removeBundlerTooling(root);
  removeStaleChecksums(root);
  for (const file of collectFiles(root)) {
    const name = path.basename(file);
    if (!ALLOWED_EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext))) {
      throw new Error(`Artefacto inesperado na release: ${name}`);
    }
  }
  const nested = collectFiles(root).filter((file) => path.dirname(file) !== root);
  const seen = new Map(
    fs.readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => [entry.name, path.join(root, entry.name)])
  );
  for (const file of nested) {
    const name = path.basename(file);
    if (seen.has(name)) {
      throw new Error(`Colisão de nome na release: ${name} (${seen.get(name)} e ${file})`);
    }
    seen.set(name, file);
  }
  for (const file of nested) {
    fs.renameSync(file, path.join(root, path.basename(file)));
  }
  removeEmptyDirs(root);
  const names = fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== 'SHA256SUMS.txt')
    .map((entry) => entry.name)
    .sort();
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
