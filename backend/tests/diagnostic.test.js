// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('diagnóstico anonimizado não vaza dados sensíveis', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-diag-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { initDatabase } from './src/db/database.js';
    import { buildAnonymizedDiagnostic } from './src/services/diagnosticService.js';
    const db = initDatabase();
    const account = db.prepare("INSERT INTO accounts (name, type, parser_type, initial_balance) VALUES (?, 'BANK', 'SANTANDER', ?)").run('Conta Secreta PT50000201231234567890154', 123456).lastInsertRowid;
    const category = db.prepare("INSERT INTO categories (name, type) VALUES ('Categoria Secreta', 'EXPENSE')").run().lastInsertRowid;
    const person = db.prepare("INSERT INTO people (name, match_keywords, notes) VALUES ('Pessoa Secreta', 'keyword-secreta', 'nota secreta')").run().lastInsertRowid;
    const insert = db.prepare('INSERT INTO transactions (account_id, category_id, person_id, date, amount, description, notes, type, external_hash, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    insert.run(account, null, person, '2023-04-17', -987654, 'COMPRA Loja Secreta 123456789', 'nota movimento secreta', 'EXPENSE', 'hash-secreto', 'IMPORT');
    insert.run(account, category, null, '2023-05-18', 876543, 'SALARIO Empresa Secreta', null, 'INCOME', 'hash-secreto-2', 'IMPORT');
    db.prepare("INSERT INTO categorization_rules (keyword, category_id, person_id) VALUES ('regra-secreta', ?, ?)").run(category, person);
    db.prepare("INSERT INTO import_quarantine (account_id, date, amount, description, external_hash, raw_data, reason) VALUES (?, '2023-06-19', -765432, 'Quarentena Secreta', 'qhash-secreto', 'raw secreto', 'EXACT_HASH')").run(account);
    db.prepare("INSERT INTO import_profiles (name, format, mapping) VALUES ('Perfil Secreto', 'delimited', '{}')").run();
    db.prepare("INSERT INTO recurring_payments (name, amount, periodicity, next_due_date, match_keywords) VALUES ('Recorrente Secreto', -654321, 'MONTHLY', '2027-01-20', 'recorrente-secreto')").run();
    console.log(JSON.stringify(buildAnonymizedDiagnostic()));
  `], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') },
    encoding: 'utf-8'
  });
  const diagnostic = JSON.parse(out.trim().split('\n').at(-1));
  const serialized = JSON.stringify(diagnostic);
  for (const secret of [
    'Conta Secreta', 'PT50000201231234567890154', 'Categoria Secreta', 'Pessoa Secreta',
    'keyword-secreta', 'nota secreta', 'Loja Secreta', '123456789', 'nota movimento secreta',
    'Empresa Secreta', 'regra-secreta', 'Quarentena Secreta', 'raw secreto', 'Perfil Secreto',
    'Recorrente Secreto', 'recorrente-secreto', 'hash-secreto', 'qhash-secreto',
    '2023-04-17', '2023-05-18', '2023-06-19', '2027-01-20',
    '987654', '876543', '765432', '654321', '123456'
  ]) assert.ok(!serialized.includes(secret), `vazou: ${secret}`);
  assert.equal(diagnostic.schema, 'financas-anonymized-diagnostic-v1');
  assert.equal(diagnostic.accounts.items.at(-1).ref, `A${diagnostic.accounts.total}`);
  assert.equal(diagnostic.transactions.total, 2);
  assert.equal(diagnostic.transactions.uncategorized, 1);
  assert.equal(diagnostic.transactions.by_year['2023'], 2);
  assert.equal(diagnostic.organization.uncategorized_description_shape.generic_prefixes.COMPRA, 1);
  assert.equal(diagnostic.imports.quarantine_by_status.PENDING, 1);
});
