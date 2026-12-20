// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAmountToCents } from '../src/utils/numberAndDate.js';
import { parseAmountUniversal } from '../src/utils/universalImport.js';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('montante com milhar sem cêntimos não encolhe x1000', () => {
  assert.equal(parseAmountUniversal('1.234'), 123400);
  assert.equal(parseAmountUniversal('1,234'), 123400);
  assert.equal(parseAmountUniversal('1.234,56'), 123456);
  assert.equal(parseAmountUniversal('1.23'), 123);
  assert.equal(parseAmountToCents('1.234'), 123400);
  assert.equal(parseAmountToCents('1.234,56'), 123456);
});

test('detalhe de pessoa não rebenta e limit negativo é limitado', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-p1-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { initDatabase } from './src/db/database.js';
    import { getPersonDetails } from './src/services/personService.js';
    import { listTransactions } from './src/services/transactionService.js';
    const db = initDatabase();
    const acc = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('Banco', 'BANK')").run().lastInsertRowid);
    const person = Number(db.prepare("INSERT INTO people (name, type, match_keywords) VALUES ('Pessoa Exemplo', 'PERSON', 'exemplo')").run().lastInsertRowid);
    const insert = db.prepare('INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, ?, ?, ?, ?)');
    for (let i = 0; i < 5; i++) insert.run(acc, '2026-01-0' + (i + 1), -100 * (i + 1), 'COMPRA EXEMPLO ' + i, 'EXPENSE');
    const details = getPersonDetails(person);
    console.log(JSON.stringify({
      detailsOk: Boolean(details),
      negativeLimit: listTransactions({ limit: -5 }).items.length,
      hugeLimit: listTransactions({ limit: 99999 }).items.length
    }));
  `], { cwd: backendDir, env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') }, encoding: 'utf-8' });
  const result = JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(result.detailsOk, true);
  assert.equal(result.negativeLimit, 1);
  assert.ok(result.hugeLimit <= 200);
  fs.rmSync(dir, { recursive: true, force: true });
});
