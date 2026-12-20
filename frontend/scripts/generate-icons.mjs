// Gera os ícones PWA (PNG) sem dependências nem binários no repositório.
// Corre como prebuild: o Vite copia public/ para dist/ já com os ícones.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(size, pixelAt) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) {
    const row = y * (1 + size * 4);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixelAt(x, y);
      raw.set([r, g, b, a], row + 1 + x * 4);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ]);
}
export function iconPng(size, maskable = false) {
  const margin = size * (maskable ? 0.18 : 0.10);
  const heights = [0.30, 0.45, 0.62, 0.82];
  const barWidth = (size - 2 * margin) / 6;
  return encodePng(size, (x, y) => {
    for (let i = 0; i < heights.length; i++) {
      const left = margin + i * 1.5 * barWidth;
      const top = size - margin - heights[i] * (size - 2 * margin);
      if (x >= left && x < left + barWidth && y >= top && y < size - margin) {
        return [52, 211, 153, 255];
      }
    }
    return [15, 23, 42, 255];
  });
}
const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'icon-192.png'), iconPng(192, false));
fs.writeFileSync(path.join(outDir, 'icon-512.png'), iconPng(512, false));
fs.writeFileSync(path.join(outDir, 'icon-maskable-512.png'), iconPng(512, true));
console.log('Ícones PWA gerados em public/icons/');
