// Gera o ícone Tauri a partir do mesmo gerador da PWA (sem binário no repo).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// pathToFileURL: import() de caminho absoluto Windows (D:\...) sem file://
// rebenta com ERR_UNSUPPORTED_ESM_URL_SCHEME; o caminho continua derivado
// da localização real da app, nunca fixo.
await import(pathToFileURL(path.join(here, '..', '..', '..', 'frontend', 'scripts', 'generate-icons.mjs')).href);
const source = path.join(here, '..', '..', '..', 'frontend', 'public', 'icons', 'icon-512.png');
const target = path.join(here, '..', 'src-tauri', 'icons', 'icon.png');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.copyFileSync(source, target);
console.log('Ícone desktop gerado em src-tauri/icons/icon.png');
