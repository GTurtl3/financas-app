// Verifica que a versão está sincronizada em todos os pacotes e, quando
// recebe uma tag (ex.: v1.1.4), que a tag corresponde à versão do código.
// Uso: node scripts/check-version.mjs [vX.Y.Z]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(repoRoot, rel), 'utf-8'));

// --- Public API ---
export function collectVersions() {
  const versions = {
    'package.json': readJson('package.json').version,
    'backend/package.json': readJson('backend/package.json').version,
    'frontend/package.json': readJson('frontend/package.json').version,
    'apps/desktop/package.json': readJson('apps/desktop/package.json').version,
    'apps/mobile/package.json': readJson('apps/mobile/package.json').version,
    'apps/desktop/src-tauri/tauri.conf.json': readJson('apps/desktop/src-tauri/tauri.conf.json').version
  };
  const cargo = fs.readFileSync(path.join(repoRoot, 'apps/desktop/src-tauri/Cargo.toml'), 'utf-8');
  versions['apps/desktop/src-tauri/Cargo.toml'] = cargo.match(/^version = "([^"]+)"/m)?.[1];
  // Lockfiles também: um bump sem regenerar o lock dessincroniza o npm ci
  // (desktop/mobile incluídos — têm lockfile próprio desde a auditoria).
  for (const rel of [
    'package-lock.json',
    'backend/package-lock.json',
    'frontend/package-lock.json',
    'apps/desktop/package-lock.json',
    'apps/mobile/package-lock.json'
  ]) {
    const lock = readJson(rel);
    versions[rel] = lock.packages?.['']?.version ?? lock.version;
  }
  return versions;
}

export function checkVersion(tag) {
  const versions = collectVersions();
  const unique = [...new Set(Object.values(versions))];
  if (unique.length !== 1 || !/^\d+\.\d+\.\d+$/.test(unique[0] || '')) {
    throw new Error(`Versões dessincronizadas: ${JSON.stringify(versions)}`);
  }
  if (tag && tag.replace(/^v/, '') !== unique[0]) {
    throw new Error(`Tag ${tag} não corresponde à versão do código ${unique[0]}. Atualiza as versões antes de criar a tag.`);
  }
  return unique[0];
}

// --- CLI ---
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(`Versão sincronizada: ${checkVersion(process.argv[2])}`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
