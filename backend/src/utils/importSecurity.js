// Hardening de importação/exportação (PR2 segurança): limites, magic bytes,
// anti-zip-bomb, schema pós-parse e neutralização de CSV formula injection.
import path from 'node:path';
import { createHttpError } from './validation.js';
import { env } from '../config/env.js';

function envInt(name, fallback, min, max) {
  const value = env.importLimitInt(name);
  if (!Number.isInteger(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function importLimits() {
  return {
    maxFileBytes: envInt('IMPORT_MAX_FILE_BYTES', 5 * 1024 * 1024, 1024, 100 * 1024 * 1024),
    // Limites por pedido separados dos por ficheiro: preparam o upload
    // múltiplo futuro sem o implementar já.
    maxTotalBytes: envInt('IMPORT_MAX_TOTAL_BYTES', 25 * 1024 * 1024, 1024, 500 * 1024 * 1024),
    maxFiles: envInt('IMPORT_MAX_FILES', 10, 1, 100),
    maxMovements: envInt('IMPORT_MAX_MOVEMENTS', 50000, 1, 1000000),
    parseTimeoutMs: envInt('IMPORT_PARSE_TIMEOUT_MS', 10000, 100, 120000),
    parseConcurrency: envInt('IMPORT_PARSE_CONCURRENCY', 2, 1, 4),
    // Teto de jobs à espera na fila de parse (buffers em memória).
    parseQueueMax: envInt('IMPORT_PARSE_QUEUE_MAX', 20, 0, 200)
  };
}

export function validateUploadBatch(files) {
  const { maxFiles, maxFileBytes, maxTotalBytes } = importLimits();
  if (!Array.isArray(files) || files.length === 0) {
    throw createHttpError(400, 'Nenhum ficheiro foi enviado.');
  }
  if (files.length > maxFiles) {
    throw createHttpError(413, 'Demasiados ficheiros num só pedido de importação.');
  }
  let total = 0;
  for (const file of files) {
    const size = file?.buffer?.length ?? file?.size ?? 0;
    if (size > maxFileBytes) throw createHttpError(413, 'O ficheiro excede o limite máximo permitido.');
    total += size;
  }
  if (total > maxTotalBytes) {
    throw createHttpError(413, 'Os ficheiros excedem o limite total permitido por pedido.');
  }
  return { count: files.length, totalBytes: total };
}

const startsWith = (buffer, bytes) => bytes.every((b, i) => buffer[i] === b);
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];
const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46]; // %PDF
const MZ_MAGIC = [0x4d, 0x5a];
const ELF_MAGIC = [0x7f, 0x45, 0x4c, 0x46];

// Anti-zip-bomb: lê o diretório central do ZIP (sem descomprimir) e impõe
// tetos de entradas, tamanho descomprimido total e rácio de compressão.
export function inspectZipArchive(buffer) {
  const limits = {
    maxEntries: envInt('IMPORT_ZIP_MAX_ENTRIES', 2000, 1, 100000),
    maxUncompressedBytes: envInt('IMPORT_ZIP_MAX_UNCOMPRESSED_BYTES', 100 * 1024 * 1024, 1024, 1024 * 1024 * 1024),
    maxRatio: envInt('IMPORT_ZIP_MAX_RATIO', 100, 2, 10000)
  };
  // End of Central Directory: assinatura PK\x05\x06, procura nos últimos 64 KiB.
  let eocd = -1;
  const scanFrom = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= scanFrom; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw createHttpError(422, 'O ficheiro Excel está corrompido ou não é um XLSX válido.');
  const entries = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (entries > limits.maxEntries) {
    throw createHttpError(422, 'O ficheiro Excel tem demasiadas entradas internas.');
  }
  if (centralOffset + centralSize > buffer.length) {
    throw createHttpError(422, 'O ficheiro Excel está corrompido ou não é um XLSX válido.');
  }
  let offset = centralOffset;
  let totalUncompressed = 0;
  let totalCompressed = 0;
  for (let n = 0; n < entries; n += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw createHttpError(422, 'O ficheiro Excel está corrompido ou não é um XLSX válido.');
    }
    totalCompressed += buffer.readUInt32LE(offset + 20);
    totalUncompressed += buffer.readUInt32LE(offset + 24);
    if (totalUncompressed > limits.maxUncompressedBytes) {
      throw createHttpError(422, 'O ficheiro Excel descomprimido excede o limite permitido.');
    }
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    offset += 46 + nameLen + extraLen + commentLen;
  }
  if (totalUncompressed > 10 * 1024 * 1024 &&
      totalCompressed > 0 && totalUncompressed / totalCompressed > limits.maxRatio) {
    throw createHttpError(422, 'O ficheiro Excel tem um rácio de compressão suspeito.');
  }
  return { entries, totalUncompressed, totalCompressed };
}

export function validateFileMagic(buffer, originalName = '') {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw createHttpError(400, 'Nenhum ficheiro foi enviado.');
  }
  if (buffer.length > importLimits().maxFileBytes) {
    throw createHttpError(413, 'O ficheiro excede o limite máximo permitido.');
  }
  const ext = path.extname(originalName || '').toLowerCase();
  const invalid = () => createHttpError(422, 'O conteúdo do ficheiro não corresponde ao formato indicado.');
  if (startsWith(buffer, MZ_MAGIC) || startsWith(buffer, ELF_MAGIC)) throw invalid();
  if (ext === '.xlsx') {
    if (!startsWith(buffer, ZIP_MAGIC)) throw invalid();
    inspectZipArchive(buffer);
  } else if (ext === '.xls') {
    // XLS legado é OLE2; alguns bancos exportam CSV/HTML com extensão .xls —
    // rejeitar binário estranho mas aceitar texto (comportamento atual via XLSX.read).
    if (startsWith(buffer, ZIP_MAGIC) || startsWith(buffer, PDF_MAGIC)) throw invalid();
    if (!startsWith(buffer, OLE_MAGIC) && buffer.includes(0)) throw invalid();
  } else if (ext === '.pdf') {
    // A spec PDF permite lixo antes do header (leitores procuram nos
    // primeiros 1024 bytes); extratos reais trazem prefixo.
    if (!buffer.subarray(0, 1024).includes(Buffer.from(PDF_MAGIC))) throw invalid();
  } else {
    // Formatos de texto: sem binário (NUL só é legítimo em UTF-16 com BOM).
    if (startsWith(buffer, ZIP_MAGIC) || startsWith(buffer, OLE_MAGIC) || startsWith(buffer, PDF_MAGIC)) throw invalid();
    const utf16 = startsWith(buffer, [0xff, 0xfe]) || startsWith(buffer, [0xfe, 0xff]);
    if (!utf16 && buffer.subarray(0, 8192).includes(0)) throw invalid();
  }
  return true;
}

const MAX_AMOUNT_CENTS = 1000000000000; // 10 mil milhões de euros
const MAX_DESCRIPTION_LENGTH = 1000;

export function validateMovements(movements) {
  if (!Array.isArray(movements)) throw createHttpError(422, 'Movimentos inválidos no ficheiro.');
  if (movements.length > importLimits().maxMovements) {
    throw createHttpError(422, 'O ficheiro tem demasiados movimentos.');
  }
  for (const movement of movements) {
    const date = movement?.date;
    const parsed = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? new Date(`${date}T00:00:00Z`) : null;
    if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
      throw createHttpError(422, 'O ficheiro contém uma data de movimento inválida.');
    }
    if (!Number.isInteger(movement.amount) || movement.amount === 0 ||
        Math.abs(movement.amount) > MAX_AMOUNT_CENTS) {
      throw createHttpError(422, 'O ficheiro contém um montante de movimento inválido.');
    }
    if (movement.balance !== null && movement.balance !== undefined &&
        (!Number.isInteger(movement.balance) || Math.abs(movement.balance) > MAX_AMOUNT_CENTS)) {
      throw createHttpError(422, 'O ficheiro contém um saldo de movimento inválido.');
    }
    if (typeof movement.description !== 'string' || movement.description.trim() === '' ||
        movement.description.length > MAX_DESCRIPTION_LENGTH) {
      throw createHttpError(422, 'O ficheiro contém uma descrição de movimento inválida.');
    }
  }
  return movements;
}

// CSV Formula Injection: células de texto começadas por = + - @ (ou tab/CR
// antes) são prefixadas com apóstrofo para folhas de cálculo as tratarem
// como texto. Números exportados como números não passam por aqui.
export function neutralizeCsvCell(value) {
  const text = String(value ?? '');
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

export function csvTextCell(value) {
  return `"${neutralizeCsvCell(value).replace(/"/g, '""')}"`;
}
