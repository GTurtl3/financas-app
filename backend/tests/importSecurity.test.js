// PR2 segurança: fixtures maliciosas rejeitadas, válidas intactas.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from '@e965/xlsx';
import { analyzeStatement } from '../src/utils/universalImport.js';
import {
  validateFileMagic, validateUploadBatch, validateMovements,
  inspectZipArchive, neutralizeCsvCell, csvTextCell
} from '../src/utils/importSecurity.js';
import { createQueue } from '../src/utils/workerQueue.js';
import { analyzeStatementInWorker } from '../src/utils/parseInWorker.js';
import { createRateLimiter } from '../src/middleware/rateLimit.js';

const status = (fn) => { try { fn(); return null; } catch (e) { return e.status; } };

test('executável renomeado .xlsx/.csv é rejeitado (magic bytes)', () => {
  const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)]);
  assert.equal(status(() => validateFileMagic(exe, 'extrato.xlsx')), 422);
  assert.equal(status(() => validateFileMagic(exe, 'extrato.csv')), 422);
  assert.equal(status(() => analyzeStatement(exe, 'extrato.xlsx')), 422);
  const elf = Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.alloc(100)]);
  assert.equal(status(() => validateFileMagic(elf, 'extrato.ofx')), 422);
  assert.equal(status(() => validateFileMagic(Buffer.from('não é pdf'), 'extrato.pdf')), 422);
  assert.equal(status(() => validateFileMagic(Buffer.from([1, 0, 2, 0, 3]), 'extrato.csv')), 422);
});

test('XLSX válido passa; zip-bomb simulada é rejeitada sem descomprimir', () => {
  const sheet = XLSX.utils.aoa_to_sheet([['Data', 'Descrição', 'Montante'], ['02/01/2026', 'Compra', '-10,50']]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Extrato');
  const buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
  assert.equal(analyzeStatement(buffer, 'extrato.xlsx').movements.length, 1);
  assert.ok(inspectZipArchive(buffer).entries >= 1);

  // Diretório central forjado a declarar 500 MB descomprimidos.
  const bomb = Buffer.from(buffer);
  const eocd = bomb.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const centralOffset = bomb.readUInt32LE(eocd + 16);
  bomb.writeUInt32LE(500 * 1024 * 1024, centralOffset + 24);
  assert.equal(status(() => inspectZipArchive(bomb)), 422);
  assert.equal(status(() => validateFileMagic(bomb, 'extrato.xlsx')), 422);
});

test('limites por ficheiro/total/nº separados (prepara upload múltiplo)', () => {
  assert.equal(validateUploadBatch([{ buffer: Buffer.alloc(10) }]).count, 1);
  assert.equal(status(() => validateUploadBatch([{ buffer: Buffer.alloc(6 * 1024 * 1024) }])), 413);
  assert.equal(status(() => validateUploadBatch(Array.from({ length: 11 }, () => ({ buffer: Buffer.alloc(1) })))), 413);
  const six = Array.from({ length: 6 }, () => ({ buffer: Buffer.alloc(5 * 1024 * 1024) }));
  assert.equal(status(() => validateUploadBatch(six)), 413); // total > 25 MB
});

test('schema pós-parse: data real, cêntimos inteiros, descrição com teto', () => {
  const ok = [{ date: '2026-01-02', amount: -1050, balance: 98950, description: 'Compra' }];
  assert.equal(validateMovements(ok), ok);
  assert.equal(status(() => validateMovements([{ ...ok[0], date: '2026-02-30' }])), 422);
  assert.equal(status(() => validateMovements([{ ...ok[0], amount: 10.5 }])), 422);
  assert.equal(status(() => validateMovements([{ ...ok[0], amount: 0 }])), 422);
  assert.equal(status(() => validateMovements([{ ...ok[0], description: 'x'.repeat(1001) }])), 422);
});

test('CSV formula injection neutralizada nos exports', () => {
  assert.equal(neutralizeCsvCell('=CMD|calc'), "'=CMD|calc");
  assert.equal(neutralizeCsvCell('+2+2'), "'+2+2");
  assert.equal(neutralizeCsvCell('-2+2'), "'-2+2");
  assert.equal(neutralizeCsvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(neutralizeCsvCell('\t=CMD'), "'\t=CMD");
  assert.equal(neutralizeCsvCell('Compra normal'), 'Compra normal');
  assert.equal(csvTextCell('=CMD'), '"\'=CMD"');
});

test('fila respeita concorrência máxima', async () => {
  const queue = createQueue(2);
  let active = 0; let maxActive = 0;
  const job = () => queue.run(async () => {
    active += 1; maxActive = Math.max(maxActive, active);
    await new Promise((r) => setTimeout(r, 20));
    active -= 1;
  });
  await Promise.all([job(), job(), job(), job(), job()]);
  assert.equal(maxActive, 2);
  assert.equal(queue.stats().completed, 5);
});

test('parser em worker: CSV válido igual ao síncrono; malicioso rejeitado', async () => {
  const csv = 'Data;Descrição;Montante\n02/01/2026;Compra;-10,50\n';
  const viaWorker = await analyzeStatementInWorker(Buffer.from(csv), 'extrato.csv');
  assert.equal(viaWorker.movements[0].amount, -1050);
  const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(50)]);
  await assert.rejects(analyzeStatementInWorker(exe, 'extrato.csv'), (e) => e.status === 422);
});

test('rate-limit devolve 429 após o máximo', () => {
  const limiter = createRateLimiter({ windowMs: 60000, max: 2 });
  const req = { ip: '127.0.0.1', baseUrl: '/api/imports', path: '/upload' };
  const res = { setHeader() {} };
  let error = null;
  const next = (e) => { error = e || null; };
  limiter(req, res, next); assert.equal(error, null);
  limiter(req, res, next); assert.equal(error, null);
  limiter(req, res, next); assert.equal(error.status, 429);
});

test('OFX/MT940 patológicos terminam depressa (sem ReDoS)', () => {
  const ofx = `<OFX>${'<STMTTRN><DTPOSTED>20260102'.repeat(2000)}`;
  const start = Date.now();
  const analysis = analyzeStatement(Buffer.from(ofx), 'extrato.ofx');
  assert.equal(analysis.movements.length, 0);
  assert.ok(Date.now() - start < 10000);
});
