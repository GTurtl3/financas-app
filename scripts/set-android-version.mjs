// Fixa versionCode/versionName do APK a partir da versão do package.json.
//
// O projeto Android é gerado pelo Capacitor (`cap add android`) e não está
// no repo: sem isto, cada geração nasce com versionCode 1 e o Android
// recusa atualizar um APK sideloaded para uma versão nova ("app not
// installed" / downgrade). O versionCode é derivado deterministicamente
// da versão semver — estável entre builds da mesma versão e crescente
// entre versões: major*1_000_000 + minor*1_000 + patch (ex.: 1.1.4 ->
// 1001004). Componentes >= 1000 são recusados para nunca colidirem com
// a versão seguinte, e o teto do Android (2_100_000_000) é respeitado.
//
// Uso: node scripts/set-android-version.mjs [caminho/build.gradle] [vX.Y.Z]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// --- Public API ---
export function versionCodeFor(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version).replace(/^v/, ''));
  if (!match) throw new Error(`Versão inválida para versionCode: ${version}`);
  const [major, minor, patch] = match.slice(1).map(Number);
  if (minor >= 1000 || patch >= 1000) {
    throw new Error(`Versão ${version}: minor/patch >= 1000 colidiria no versionCode derivado.`);
  }
  const code = major * 1_000_000 + minor * 1_000 + patch;
  if (code < 1 || code > 2_100_000_000) {
    throw new Error(`Versão ${version}: versionCode ${code} fora do intervalo Android (1..2100000000).`);
  }
  return code;
}

export function patchBuildGradle(content, version) {
  const clean = String(version).replace(/^v/, '');
  const code = versionCodeFor(clean);
  if (!/versionCode\s+\d+/.test(content)) {
    throw new Error('build.gradle sem "versionCode <número>": projeto Android inesperado, nada alterado.');
  }
  if (!/versionName\s+"[^"]*"/.test(content)) {
    throw new Error('build.gradle sem versionName "...": projeto Android inesperado, nada alterado.');
  }
  return content
    .replace(/versionCode\s+\d+/, `versionCode ${code}`)
    .replace(/versionName\s+"[^"]*"/, `versionName "${clean}"`);
}

export function setAndroidVersion(gradlePath, version) {
  const before = fs.readFileSync(gradlePath, 'utf-8');
  const after = patchBuildGradle(before, version);
  if (after !== before) fs.writeFileSync(gradlePath, after);
  return versionCodeFor(version);
}

// --- CLI ---
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const gradlePath = process.argv[2]
      || path.join(repoRoot, 'apps/mobile/android/app/build.gradle');
    const version = process.argv[3]
      || JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf-8')).version;
    const code = setAndroidVersion(gradlePath, version);
    console.log(`Android versionName ${String(version).replace(/^v/, '')} / versionCode ${code} em ${gradlePath}`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
