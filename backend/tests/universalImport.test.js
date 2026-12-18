// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSX from '@e965/xlsx';
import { analyzeStatement, previewFromAnalysis } from '../src/utils/universalImport.js';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('banco fictício desconhecido: CSV ; latin1, débito/crédito, confiança e pré-visualização', () => {
  const csv = [
    'Extrato Banco Exemplo',
    'Data;Histórico;Débito;Crédito;Saldo',
    '02/01/2026;COMPRA CAFÉ;10,50;;989,50',
    '03/01/2026;SALÁRIO;;1.000,00;1.989,50'
  ].join('\n');
  const buffer = Buffer.from(csv, 'latin1');
  const analysis = analyzeStatement(buffer, 'extrato.csv');
  assert.equal(analysis.format, 'delimited');
  assert.equal(analysis.delimiter, ';');
  assert.equal(analysis.movements.length, 2);
  assert.equal(analysis.movements[0].amount, -1050);
  assert.equal(analysis.movements[1].amount, 100000);
  assert.equal(analysis.movements[1].balance, 198950);
  assert.ok(analysis.confidence >= 0.7, `confiança ${analysis.confidence}`);
  const preview = previewFromAnalysis(analysis);
  assert.equal(preview.totalMovements, 2);
  assert.equal(preview.preview.length, 2);
});

test('TSV com datas MDY e decimal ponto; mapeamento manual e sinal invertido', () => {
  const tsv = ['Date\tDescription\tAmount', '01/13/2026\tCoffee Shop\t-4.50', '01/14/2026\tPayroll\t2000.00'].join('\n');
  const analysis = analyzeStatement(Buffer.from(tsv), 'statement.tsv');
  assert.equal(analysis.format, 'tsv');
  assert.equal(analysis.mapping.dateFormat, 'MDY');
  assert.equal(analysis.movements[0].date, '2026-01-13');
  assert.equal(analysis.movements[0].amount, -450);

  const inverted = analyzeStatement(Buffer.from(tsv), 'statement.tsv', { invertSign: true });
  assert.equal(inverted.movements[0].amount, 450);
});

test('XLSX genérico sem perfil Santander/Revolut', () => {
  const rows = [['Fecha', 'Concepto', 'Importe'], ['05/02/2026', 'Compra ejemplo', '-25,99']];
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Movimientos');
  const buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
  const analysis = analyzeStatement(buffer, 'movimientos.xlsx');
  assert.equal(analysis.format, 'excel');
  assert.equal(analysis.movements[0].amount, -2599);
});

test('OFX/QFX, QIF e MT940 sintéticos com saldo final', () => {
  const ofx = `OFXHEADER:100
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260102<TRNAMT>-10.50<FITID>abc1<NAME>Loja Exemplo</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260103<TRNAMT>1000.00<FITID>abc2<NAME>Salario Exemplo</STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>1989.50<DTASOF>20260103</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  const fromOfx = analyzeStatement(Buffer.from(ofx), 'extrato.ofx');
  assert.equal(fromOfx.format, 'ofx');
  assert.equal(fromOfx.movements.length, 2);
  assert.equal(fromOfx.statementBalance, 198950);

  const qif = ['!Type:Bank', 'D01/02/2026', 'T-10.50', 'PLoja Exemplo', '^', 'D01/03/2026', 'T1000.00', 'PSalario Exemplo', '^'].join('\n');
  const fromQif = analyzeStatement(Buffer.from(qif), 'extrato.qif');
  assert.equal(fromQif.movements.length, 2);
  assert.equal(fromQif.movements[1].amount, 100000);

  const mt940 = [':20:EXEMPLO', ':25:PT50000000000000000000000', ':28C:1/1', ':60F:C260101EUR1000,00',
    ':61:2601020102D10,50NTRFNONREF', ':86:COMPRA LOJA EXEMPLO',
    ':61:2601030103C1000,00NTRFNONREF', ':86:SALARIO EXEMPLO', ':62F:C260103EUR1989,50'].join('\n');
  const fromMt = analyzeStatement(Buffer.from(mt940), 'extrato.mt940');
  assert.equal(fromMt.format, 'mt940');
  assert.equal(fromMt.movements[0].amount, -1050);
  assert.equal(fromMt.movements[0].description, 'COMPRA LOJA EXEMPLO');
  assert.equal(fromMt.statementBalance, 198950);
});

test('PDF síncrono é assistido; automático só Santander via worker', () => {
  const analysis = analyzeStatement(Buffer.from('%PDF-1.4 exemplo'), 'extrato.pdf');
  assert.equal(analysis.format, 'pdf');
  assert.equal(analysis.assisted, true);
  assert.equal(analysis.movements.length, 0);
  assert.ok(analysis.warning.includes('Santander'));
});

test('import universal em conta genérica + perfil guardado + quarentena/balance_check', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-universal-'));
  const code = `
    import { initDatabase } from './src/db/database.js';
    import * as importService from './src/services/importService.js';
    import { createAccount } from './src/services/accountService.js';
    const db = initDatabase();
    const account = createAccount({ name: 'Banco Exemplo', type: 'CARD', parser_type: 'GENERIC', currency: 'USD', initial_balance: 100000 });
    const csv = ['Data;Historico;Valor;Saldo','02/01/2026;COMPRA EXEMPLO;-10,50;989,50','03/01/2026;SALARIO EXEMPLO;1000,00;1989,50'].join('\\n');
    const preview = importService.previewStatementFile({ fileBuffer: Buffer.from(csv), originalName: 'e.csv' });
    const first = importService.importStatementFile({ accountId: account.id, fileBuffer: Buffer.from(csv), originalName: 'e.csv', saveProfileName: 'Banco Exemplo CSV' });
    const profiles = importService.listImportProfiles();
    const saved = profiles.find((p) => p.name === 'Banco Exemplo CSV');
    const second = importService.importStatementFile({ accountId: account.id, fileBuffer: Buffer.from(csv), originalName: 'e.csv', profileId: saved.id });
    console.log(JSON.stringify({ preview: preview.totalMovements, confidence: preview.confidence,
      imported: first.importedCount, balanceMatches: first.balance_check.matches,
      builtin: profiles.filter((p) => p.builtin).length, savedMapping: saved.mapping,
      secondImported: second.importedCount, secondQuarantined: second.quarantinedCount,
      currency: account.currency, type: account.type }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir, env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') }, encoding: 'utf-8'
  });
  const result = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(result.preview, 2);
  assert.ok(result.confidence >= 0.7);
  assert.equal(result.imported, 2);
  assert.equal(result.balanceMatches, true);
  assert.equal(result.builtin, 2);
  assert.equal(result.savedMapping.amountHeader, 'Valor');
  assert.equal(result.secondImported, 0);
  assert.ok(result.secondQuarantined >= 1);
  assert.equal(result.currency, 'USD');
  assert.equal(result.type, 'CARD');
});

test('migração BD antiga: accounts ganha tipos genéricos sem perder dados', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-migracao-'));
  const dbPath = path.join(dir, 'old.sqlite');
  const setup = `
    import Database from 'better-sqlite3';
    const db = new Database(process.env.DB_PATH);
    db.exec("CREATE TABLE accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, type TEXT NOT NULL CHECK (type IN ('BANK','REVOLUT','CASH')), parser_type TEXT NOT NULL DEFAULT 'MANUAL' CHECK (parser_type IN ('SANTANDER','REVOLUT','MANUAL')), initial_balance INTEGER NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'EUR', is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')))");
    db.prepare("INSERT INTO accounts (name, type, parser_type, initial_balance) VALUES ('Antiga','BANK','SANTANDER',12345)").run();
    db.close();
  `;
  execFileSync(process.execPath, ['--input-type=module', '-e', setup], {
    cwd: backendDir, env: { ...process.env, DB_PATH: dbPath }, encoding: 'utf-8'
  });
  const code = `
    import { initDatabase } from './src/db/database.js';
    import { createAccount } from './src/services/accountService.js';
    const db = initDatabase();
    const old = db.prepare("SELECT * FROM accounts WHERE name='Antiga'").get();
    const generic = createAccount({ name: 'Cartao Exemplo', type: 'CARD', parser_type: 'GENERIC', currency: 'EUR' });
    initDatabase();
    console.log(JSON.stringify({ oldBalance: old.initial_balance, genericType: generic.type,
      profilesTable: Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='import_profiles'").get()) }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir, env: { ...process.env, DB_PATH: dbPath }, encoding: 'utf-8'
  });
  const result = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(result.oldBalance, 12345);
  assert.equal(result.genericType, 'CARD');
  assert.equal(result.profilesTable, true);
});
