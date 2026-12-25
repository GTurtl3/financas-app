// Bundle portátil Linux x64: node scripts/package-linux.mjs (runner Linux x64)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPortableBundle } from './lib/portableBuilder.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const result = await buildPortableBundle({
  root, platform: 'linux', arch: 'x64',
  outDir: path.join(root, 'dist-linux', 'FinancasApp')
});
console.log(`Bundle Linux criado: ${result.archivePath}`);
