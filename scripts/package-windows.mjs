// Bundle portátil Windows x64 (runner Windows): npm run build && node scripts/package-windows.mjs
// NOTA Smart App Control: node.exe oficial é assinado, mas better-sqlite3
// (.node) não é — o SAC pode bloqueá-lo. Não desligar o SAC; Docker é a
// via garantida. Ver docs/instalador-windows.md.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPortableBundle } from './lib/portableBuilder.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const result = await buildPortableBundle({
  root, platform: 'win32', arch: 'x64',
  outDir: path.join(root, 'dist-windows', 'FinancasApp'), makeArchive: false
});
console.log(`Bundle Windows criado em ${result.outDir} (backend: ${result.backendFiles}, frontend-dist: ${result.frontendFiles}; scan final limpo)`);
