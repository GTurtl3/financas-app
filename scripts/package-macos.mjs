// Bundle portátil macOS arm64: node scripts/package-macos.mjs (runner macOS arm64)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPortableBundle } from './lib/portableBuilder.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const result = await buildPortableBundle({
  root, platform: 'darwin', arch: 'arm64',
  outDir: path.join(root, 'dist-macos', 'FinancasApp')
});
console.log(`Bundle macOS criado: ${result.archivePath}`);
