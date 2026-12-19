// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseSantanderPdfText } from '../src/utils/santanderPdf.js';

// Texto sintético no formato do Extrato Consolidado (sem dados reais).
const SAMPLE = `
BANCO SANTANDER TOTTA, S.A.
Extrato Consolidado
IBAN: PT50001800030000000000000
Detalhe de Movimentos da Conta à Ordem
Moeda: EUR
Data Mov Valor Descritivo do Movimento Moeda Valor Saldo
Saldo Inicial EUR 100,00
02-01 02-01 COMPRA EXEMPLO -25,50 74,50
03-01 03-01 TRANSFERENCIA RECEBIDA 200,00 274,50
Continua
EXTRATO Nº 1 CONTA Nº 0003.00000000000 PERÍODO DE 2026-01-01 A 2026-01-31 PÁGINA 002/002
Data Mov Valor Descritivo do Movimento Moeda Valor Saldo
Continuação
04-01 04-01 PAGAMENTO SERVICO -4,50 270,00
Saldo Contabilístico Final EUR
Saldo Disponível Final EUR
270,00
270,00
`;

test('parser PDF Santander: movimentos, saldo inicial/final e soma validam', () => {
  const parsed = parseSantanderPdfText(SAMPLE);
  assert.equal(parsed.movements.length, 3);
  assert.equal(parsed.movements[0].date, '2026-01-02');
  assert.equal(parsed.movements[0].amount, -2550);
  assert.equal(parsed.balanceValidation.initial_balance, 10000);
  assert.equal(parsed.balanceValidation.final_balance, 27000);
  assert.equal(parsed.balanceValidation.movements_sum, 17000);
  assert.equal(parsed.balanceValidation.ok, true);
  assert.equal(parsed.detectedAccount.bank, 'Santander');
  assert.ok(parsed.detectedAccount.account_masked.endsWith('0000'));
});

test('parser PDF Santander: saldo que não confere é assinalado', () => {
  const parsed = parseSantanderPdfText(SAMPLE.replace('270,00\n270,00', '999,00\n999,00'));
  assert.equal(parsed.balanceValidation.ok, false);
  assert.ok(parsed.warning);
});

test('parser PDF: PDF de outro banco é recusado', () => {
  assert.throws(() => parseSantanderPdfText('Extrato Banco Exemplo'), /não reconhecido/);
});

// Lote + seed: BD temporária própria
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-batch-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const { initDatabase, closeDatabase } = await import('../src/db/database.js');
const importService = await import('../src/services/importService.js');

test('seed novo não cria Santander/Revolut', () => {
  const db = initDatabase();
  const names = db.prepare('SELECT name FROM accounts ORDER BY id').all().map((r) => r.name);
  assert.deepEqual(names, ['Dinheiro']);
});

test('lote: erro isolado, anti-duplicados entre ficheiros, conta detetada criada', async () => {
  const csv = Buffer.from(
    'Data Operação;Descrição;Montante;Saldo\n02/01/2026;COMPRA EXEMPLO;-25,50;74,50\n03/01/2026;TRANSFERENCIA;200,00;274,50\n',
    'utf-8'
  );
  const bad = Buffer.from('isto não é um extrato\n', 'utf-8');
  const files = [
    { fileBuffer: csv, originalName: 'santander-janeiro.csv' },
    { fileBuffer: bad, originalName: 'mau.csv' },
    { fileBuffer: csv, originalName: 'santander-janeiro-copia.csv' }
  ];

  const preview = await importService.previewBatchAsync({ files });
  assert.equal(preview.total_files, 3);
  assert.equal(preview.files[0].ok, true);
  assert.equal(preview.files[0].preview.detectedAccount.bank, 'Santander');

  const result = await importService.importBatchAsync({ files, createDetectedAccount: true });
  assert.equal(result.ok_files, 2);
  assert.equal(result.files[1].ok, false);
  // 2 importados do 1.º; cópia vai para quarentena (duplicados), não duplica
  assert.equal(result.importedCount, 2);
  assert.ok(result.quarantinedCount >= 2);

  const db = initDatabase();
  const account = db.prepare("SELECT * FROM accounts WHERE name = 'Santander'").get();
  assert.ok(account);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM transactions WHERE account_id = ?').get(account.id).c, 2);
  closeDatabase();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('parser PDF Santander: período PT atravessa dez->jan e expõe período', () => {
  const parsed = parseSantanderPdfText(SAMPLE
    .replace('PERÍODO DE 2026-01-01 A 2026-01-31', 'PERÍODO DE 01-12-2017 A 31-01-2018')
    .replace('02-01 02-01', '02-12 02-12').replace('03-01 03-01', '03-01 03-01').replace('04-01 04-01', '04-01 04-01'));
  assert.deepEqual(parsed.movements.map((m) => m.date), ['2017-12-02', '2018-01-03', '2018-01-04']);
  assert.deepEqual(parsed.statementPeriod, { start: '2017-12-01', end: '2018-01-31' });
});

test('parser PDF Santander: sem período com ano recusa (não inventa ano)', () => {
  assert.throws(() => parseSantanderPdfText(SAMPLE.replace(/PERÍODO DE .*? PÁGINA/, 'PÁGINA')), /período \(com ano\)/);
});
