// Gera os ícones Tauri a partir do mesmo gerador da PWA (sem binário no repo).
// Windows exige icon.ico e macOS icon.icns; Linux usa os PNG. Todos os
// caminhos derivam da localização real da app, nunca fixos.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// pathToFileURL: import() de caminho absoluto Windows (D:\...) sem file://
// rebenta com ERR_UNSUPPORTED_ESM_URL_SCHEME.
const { iconPng } = await import(
  pathToFileURL(path.join(here, '..', '..', '..', 'frontend', 'scripts', 'generate-icons.mjs')).href
);
const iconsDir = path.join(here, '..', 'src-tauri', 'icons');
fs.mkdirSync(iconsDir, { recursive: true });

// --- PNG por tamanho (Linux + base dos outros formatos) ---
const pngBySize = new Map();
for (const size of [16, 32, 48, 64, 128, 256, 512]) pngBySize.set(size, iconPng(size));
fs.writeFileSync(path.join(iconsDir, 'icon.png'), pngBySize.get(512));
fs.writeFileSync(path.join(iconsDir, '32x32.png'), pngBySize.get(32));
fs.writeFileSync(path.join(iconsDir, '128x128.png'), pngBySize.get(128));
fs.writeFileSync(path.join(iconsDir, '128x128@2x.png'), pngBySize.get(256));

// --- Windows .ico: PNG embebidos (suportado desde o Vista) ---
function encodeIco(sizes) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reservado
  header.writeUInt16LE(1, 2); // tipo: ícone
  header.writeUInt16LE(sizes.length, 4);
  let offset = 6 + sizes.length * 16;
  const entries = [];
  const images = [];
  for (const size of sizes) {
    const png = pngBySize.get(size);
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size; // 0 = 256
    entry[1] = size >= 256 ? 0 : size;
    entry.writeUInt16LE(1, 4); // planos
    entry.writeUInt16LE(32, 6); // bits por pixel
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += png.length;
    entries.push(entry);
    images.push(png);
  }
  return Buffer.concat([header, ...entries, ...images]);
}
fs.writeFileSync(path.join(iconsDir, 'icon.ico'), encodeIco([16, 32, 48, 64, 128, 256]));

// --- macOS .icns: PNG embebidos por tipo ---
function encodeIcns(typeBySize) {
  const chunks = [];
  for (const [type, size] of typeBySize) {
    const png = pngBySize.get(size);
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32BE(8 + png.length, 4);
    chunks.push(head, png);
  }
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(8);
  header.write('icns', 0, 'ascii');
  header.writeUInt32BE(8 + body.length, 4);
  return Buffer.concat([header, body]);
}
fs.writeFileSync(
  path.join(iconsDir, 'icon.icns'),
  encodeIcns([['ic11', 32], ['ic12', 64], ['ic07', 128], ['ic13', 256], ['ic08', 256], ['ic14', 512], ['ic09', 512]])
);
console.log('Ícones desktop gerados em src-tauri/icons/ (png, ico, icns)');
