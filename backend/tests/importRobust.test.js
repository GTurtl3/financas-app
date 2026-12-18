// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSX from '@e965/xlsx';
import { readRowsFromBuffer } from '../src/utils/fileReader.js';
import { parseSantanderRows } from '../src/utils/parsers/santanderParser.js';
import { descriptionSimilarity } from '../src/services/importService.js';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function santanderRows() {
  return [
    ['Data Operação', 'Descrição', 'Montante', 'Saldo'],
    ['02/01/2026', 'COMPRA EXEMPLO', '-10,50', '989,50'],
    ['03/01/2026', 'SALARIO EXEMPLO', '1000,00', '1989,50']
  ];
}

test('parser Santander lê CSV, XLSX e XLS sintéticos', () => {
  const csv = Buffer.from(santanderRows().map((r) => r.join(';')).join('\n'), 'utf-8');
  const fromCsv = parseSantanderRows(readRowsFromBuffer(csv, 'extrato.csv')).movements;
  assert.equal(fromCsv.length, 2);
  assert.equal(fromCsv[0].amount, -1050);
  assert.equal(fromCsv[1].balance, 198950);

  for (const bookType of ['xlsx', 'xls']) {
    const sheet = XLSX.utils.aoa_to_sheet(santanderRows());
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Extrato');
    const buffer = XLSX.write(book, { type: 'buffer', bookType });
    const parsed = parseSantanderRows(readRowsFromBuffer(buffer, `extrato.${bookType}`)).movements;
    assert.equal(parsed.length, 2, bookType);
    assert.equal(parsed[0].amount, -1050, bookType);
  }
});

test('descriptionSimilarity distingue descrições', () => {
  assert.ok(descriptionSimilarity('COMPRA CONTINENTE LISBOA', 'COMPRA CONTINENTE PORTO') >= 0.5);
  assert.ok(descriptionSimilarity('COMPRA CONTINENTE', 'PAGAMENTO GINASIO') < 0.5);
});

test('import com balance_check, duplicado inteligente e sugestões de regras', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-import-'));
  const code = `
    import { initDatabase } from './src/db/database.js';
    import * as importService from './src/services/importService.js';
    import { createTransaction } from './src/services/transactionService.js';
    const db = initDatabase();
    const accountId = db.prepare("INSERT INTO accounts (name, type, parser_type, initial_balance) VALUES ('Santander Teste', 'BANK', 'SANTANDER', 0)").run().lastInsertRowid;
    db.prepare('UPDATE accounts SET initial_balance = 100000 WHERE id = ?').run(accountId);

    const csv = [
      'Data Operação;Descrição;Montante;Saldo',
      '02/01/2026;COMPRA EXEMPLO;-10,50;989,50',
      '03/01/2026;SALARIO EXEMPLO;1000,00;1989,50'
    ].join('\\n');
    const first = importService.importStatementFile({
      accountId, fileBuffer: Buffer.from(csv), originalName: 'extrato.csv'
    });

    // Mesmo valor 1 dia depois, descrição diferente: não deve ir para quarentena
    const csv2 = [
      'Data Operação;Descrição;Montante;Saldo',
      '03/01/2026;PAGAMENTO GINASIO EXEMPLO;-10,50;1979,00'
    ].join('\\n');
    const second = importService.importStatementFile({
      accountId, fileBuffer: Buffer.from(csv2), originalName: 'extrato2.csv'
    });

    // Sugestões: 3 movimentos repetidos sem categoria
    for (const date of ['2026-01-05', '2026-01-12', '2026-01-19']) {
      createTransaction({ account_id: accountId, date, description: 'CAFE EXEMPLO CENTRO', amount: -150, type: 'EXPENSE' });
    }
    const suggestions = importService.suggestRules();
    const rulesBefore = db.prepare('SELECT COUNT(*) AS n FROM categorization_rules').get().n;

    console.log(JSON.stringify({
      imported: first.importedCount,
      balanceMatches: first.balance_check?.matches,
      secondImported: second.importedCount,
      secondQuarantined: second.quarantinedCount,
      suggestion: suggestions.find((s) => s.keyword.includes('CAFE')) || null,
      rulesBefore
    }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') },
    encoding: 'utf-8'
  });
  const result = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(result.imported, 2);
  assert.equal(result.balanceMatches, true);
  assert.equal(result.secondImported, 1);
  assert.equal(result.secondQuarantined, 0);
  assert.ok(result.suggestion);
  assert.equal(result.suggestion.count, 3);
});
