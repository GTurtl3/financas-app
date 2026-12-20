// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('pesquisa de movimentos: sem acentos, %/_ literais, conta/categoria/pessoa/tag', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-search-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { initDatabase } from './src/db/database.js';
    import { listTransactions } from './src/services/transactionService.js';
    const db = initDatabase();
    const acc = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('Banco Açores', 'BANK')").run().lastInsertRowid);
    const cat = Number(db.prepare("INSERT INTO categories (name, type) VALUES ('Alimentação', 'EXPENSE')").run().lastInsertRowid);
    const person = Number(db.prepare("INSERT INTO people (name, type) VALUES ('João Exemplo', 'PERSON')").run().lastInsertRowid);
    const tag = Number(db.prepare("INSERT INTO tags (name) VALUES ('Viagem Açores')").run().lastInsertRowid);
    const insert = db.prepare('INSERT INTO transactions (account_id, category_id, person_id, date, amount, description, type) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const a = Number(insert.run(acc, cat, person, '2026-01-01', -1000, 'COMPRA PÃO 50%_DESC', 'EXPENSE').lastInsertRowid);
    insert.run(acc, null, null, '2026-01-02', -2000, 'OUTRA COISA', 'EXPENSE');
    db.prepare('INSERT INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)').run(a, tag);
    const total = (search) => listTransactions({ limit: 50, search }).total;
    console.log(JSON.stringify({
      pao: total('pao'),
      alimentacao: total('alimentacao'),
      acores: total('acores'),
      joao: total('joao'),
      ferias: total('viagem acores'),
      percent: total('50%_'),
      wildcard: total('%'),
      underscore: total('_')
    }));
  `], { cwd: backendDir, env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') }, encoding: 'utf-8' });
  const result = JSON.parse(out.trim().split('\n').at(-1));
  assert.deepEqual(result, {
    pao: 1, alimentacao: 1, acores: 2, joao: 1, ferias: 1, percent: 1, wildcard: 1, underscore: 1
  });
  fs.rmSync(dir, { recursive: true, force: true });
});
