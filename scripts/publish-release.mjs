// Publica a GitHub Release de forma idempotente.
//
// `gh release create` rebenta se a release já existir, por isso um rerun
// do workflow (ex.: upload parcial, job repetido) falhava sempre. Aqui:
// se a release não existe, cria com os assets; se já existe, faz
// `gh release upload --clobber` dos mesmos assets (substitui por nome,
// sem duplicar). Um erro de `gh release view` que não seja "não existe"
// (auth/rede) aborta em vez de tentar criar às cegas.
//
// Uso: node scripts/publish-release.mjs <tag> [pasta-dist]
// Requer gh autenticado (GH_TOKEN no CI). GITHUB_REPOSITORY, se definido,
// é passado como --repo.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// --- Helpers ---
function defaultRun(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf-8' });
  return {
    status: result.status ?? 1,
    stdout: result.stdout || '',
    stderr: result.stderr || String(result.error?.message || '')
  };
}

export function listReleaseAssets(dir) {
  const root = path.resolve(dir);
  if (!fs.existsSync(root)) throw new Error(`Pasta de artefactos não existe: ${root}`);
  const files = fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
  if (files.length === 0) throw new Error(`Sem artefactos para publicar em ${root}`);
  if (!files.includes('SHA256SUMS.txt')) {
    throw new Error(`SHA256SUMS.txt em falta em ${root}: correr scripts/flatten-release.mjs primeiro.`);
  }
  return files.map((name) => path.join(root, name));
}

// --- Public API ---
export function publishRelease({ tag, dir = 'dist', repo = process.env.GITHUB_REPOSITORY, run = defaultRun }) {
  if (!tag) throw new Error('Tag em falta: node scripts/publish-release.mjs <tag> [pasta-dist]');
  const assets = listReleaseAssets(dir);
  const repoArgs = repo ? ['--repo', repo] : [];

  const view = run('gh', ['release', 'view', tag, '--json', 'assets', ...repoArgs]);
  if (view.status === 0) {
    // Rerun: apagar assets obsoletos (fora do conjunto atual) antes do upload.
    let existing = [];
    try { existing = JSON.parse(view.stdout || '{}').assets || []; } catch { existing = []; }
    const wanted = new Set(assets.map((a) => path.basename(a)));
    for (const asset of existing) {
      if (!asset?.name || wanted.has(asset.name)) continue;
      const del = run('gh', ['release', 'delete-asset', tag, asset.name, '--yes', ...repoArgs]);
      if (del.status !== 0) throw new Error(`gh release delete-asset ${asset.name} falhou: ${del.stderr.trim()}`);
    }
    const upload = run('gh', ['release', 'upload', tag, ...assets, '--clobber', ...repoArgs]);
    if (upload.status !== 0) {
      throw new Error(`gh release upload falhou: ${upload.stderr.trim() || upload.stdout.trim()}`);
    }
    return { action: 'uploaded', tag, assets };
  }
  if (!/release not found|not found/i.test(view.stderr)) {
    throw new Error(`gh release view falhou (não é "release inexistente"): ${view.stderr.trim() || view.stdout.trim()}`);
  }
  const create = run('gh', [
    'release', 'create', tag, ...assets,
    '--title', `FinançasApp ${tag}`,
    '--notes', 'Descarregar e abrir: portáteis Windows/Linux/macOS sem Docker nem terminal; telemóvel via PWA + Tailscale. Sem assinatura paga: SmartScreen/Smart App Control/Gatekeeper podem avisar. Ver SHA256SUMS.txt.',
    ...repoArgs
  ]);
  if (create.status !== 0) {
    throw new Error(`gh release create falhou: ${create.stderr.trim() || create.stdout.trim()}`);
  }
  return { action: 'created', tag, assets };
}

// --- CLI ---
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = publishRelease({ tag: process.argv[2], dir: process.argv[3] || 'dist' });
    console.log(result.action === 'created'
      ? `Release ${result.tag} criada com ${result.assets.length} assets.`
      : `Release ${result.tag} já existia: ${result.assets.length} assets (re)enviados com --clobber.`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
