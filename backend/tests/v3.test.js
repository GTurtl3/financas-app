// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Cada cenário corre num processo filho com DB_PATH próprio (initDatabase
// é singleton) e dados 100% sintéticos.
const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runScenario(dbPath, code) {
  const out = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', code],
    {
      cwd: backendDir,
      env: { ...process.env, DB_PATH: dbPath },
      encoding: 'utf-8'
    }
  );
  const lastLine = out.trim().split('\n').at(-1);
  return JSON.parse(lastLine);
}

function tempDbPath(label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `financas-${label}-`));
  return path.join(dir, 'test.sqlite');
}

test('BD nova: schema v3 completo, seed com BOTH e tags base', () => {
  const result = runScenario(tempDbPath('fresh'), `
    import { initDatabase } from './src/db/database.js';
    const db = initDatabase();
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name);
    const both = db.prepare("SELECT COUNT(*) AS n FROM categories WHERE type='BOTH'").get().n;
    const tags = db.prepare('SELECT name FROM tags ORDER BY name').all().map(r => r.name);
    const ruleCols = db.prepare('PRAGMA table_info(categorization_rules)').all().map(c => c.name);
    console.log(JSON.stringify({ tables, both, tags, ruleHasPerson: ruleCols.includes('person_id') }));
  `);
  for (const t of ['tags', 'transaction_tags', 'categorization_rule_tags']) {
    assert.ok(result.tables.includes(t), `falta tabela ${t}`);
  }
  assert.ok(result.both >= 1);
  assert.deepEqual(result.tags, ['Dinheiro', 'Estrangeiro', 'Fixo', 'IRS', 'Imprevisto', 'MBWAY', 'Reembolsável', 'Subscrição', 'Trabalho', 'Viagem']);
  assert.equal(result.ruleHasPerson, true);
});

test('migração BD antiga (pré-v3) preserva dados e é idempotente', () => {
  const dbPath = tempDbPath('old');
  // Cria uma BD "antiga": categories sem BOTH, regras sem person_id, sem tags.
  runScenario(dbPath, `
    import Database from 'better-sqlite3';
    const db = new Database(process.env.DB_PATH);
    db.exec(\`
      CREATE TABLE accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL DEFAULT 'CHECKING', initial_balance INTEGER NOT NULL DEFAULT 0,
        color TEXT NOT NULL DEFAULT '#10B981', icon TEXT NOT NULL DEFAULT 'wallet',
        created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL CHECK (type IN ('EXPENSE','INCOME')),
        color TEXT NOT NULL DEFAULT '#64748B', icon TEXT NOT NULL DEFAULT 'tag',
        created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE categorization_rules (id INTEGER PRIMARY KEY AUTOINCREMENT, keyword TEXT NOT NULL,
        match_type TEXT NOT NULL DEFAULT 'CONTAINS',
        category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
        auto_type TEXT, account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
        priority INTEGER NOT NULL DEFAULT 10, created_at TEXT NOT NULL DEFAULT (datetime('now')));
      INSERT INTO accounts (name) VALUES ('Conta Sintética');
      INSERT INTO categories (name, type) VALUES ('Viagens', 'EXPENSE'), ('Salário', 'INCOME');
      INSERT INTO categorization_rules (keyword, category_id) VALUES ('HOTEL EXEMPLO', 1);
    \`);
    db.close();
    console.log(JSON.stringify({ created: true }));
  `);

  const migrate = `
    import { initDatabase } from './src/db/database.js';
    const db = initDatabase();
    // BOTH passa a ser aceite depois da migração
    db.prepare("UPDATE categories SET type='BOTH' WHERE name='Viagens'").run();
    const cats = db.prepare('SELECT name, type FROM categories ORDER BY id').all();
    const rules = db.prepare('SELECT keyword, category_id, person_id FROM categorization_rules').all();
    const tags = db.prepare('SELECT COUNT(*) AS n FROM tags').get().n;
    const fk = db.pragma('foreign_key_check').length;
    console.log(JSON.stringify({ cats, rules, tags, fk }));
  `;
  const first = runScenario(dbPath, migrate);
  // Categorias existentes intactas + reais v1/v2 acrescentadas uma vez (Viagens já existia).
  assert.deepEqual(first.cats, [
    { name: 'Viagens', type: 'BOTH' },
    { name: 'Salário', type: 'INCOME' },
    { name: 'Transferências entre Pessoas', type: 'BOTH' },
    { name: 'Reembolsos e Partilhas', type: 'BOTH' },
    { name: 'Poupança e Investimento', type: 'BOTH' },
    { name: 'Crédito e Dívidas', type: 'BOTH' },
    { name: 'Educação e Formação', type: 'EXPENSE' },
    { name: 'Saúde', type: 'EXPENSE' },
    { name: 'Alimentação e Supermercado', type: 'EXPENSE' },
    { name: 'Trabalho e Negócio', type: 'BOTH' },
    { name: 'Animais', type: 'EXPENSE' }
  ]);
  assert.equal(first.rules.length, 1);
  assert.equal(first.rules[0].keyword, 'HOTEL EXEMPLO');
  assert.equal(first.rules[0].category_id, 1);
  assert.equal(first.rules[0].person_id, null);
  assert.equal(first.tags, 4);
  assert.equal(first.fk, 0);

  // Segunda arranque: sem erros, sem duplicar tags/categorias
  const second = runScenario(dbPath, migrate);
  assert.deepEqual(second, first);
});

test('tags CRUD + movimento com tags + bulk add_tag_ids + regra 2.0', () => {
  const result = runScenario(tempDbPath('tags'), `
    import { initDatabase } from './src/db/database.js';
    import { createTag, listTags } from './src/services/tagService.js';
    import { createTransaction, listTransactions, bulkUpdateTransactions } from './src/services/transactionService.js';
    import { createRule, listRules } from './src/services/ruleService.js';
    const db = initDatabase();
    const accountId = db.prepare('SELECT id FROM accounts ORDER BY id LIMIT 1').get().id;
    const tag = createTag({ name: '#Teste', color: '#123456' });
    const tx = createTransaction({
      account_id: accountId, date: '2026-01-05', amount: -1230,
      description: 'Compra Sintética', type: 'EXPENSE', tag_ids: [tag.id]
    });
    const tx2 = createTransaction({
      account_id: accountId, date: '2026-01-06', amount: -500,
      description: 'Outra Compra Sintética', type: 'EXPENSE'
    });
    bulkUpdateTransactions({ ids: [tx2.id], add_tag_ids: [tag.id] });
    const listed = listTransactions({ tagId: tag.id });
    const rule = createRule({ keyword: 'SINTÉTICA', match_type: 'CONTAINS', tag_ids: [tag.id] });
    const rules = listRules();
    console.log(JSON.stringify({
      tagName: tag.name,
      txTags: (tx.tags || []).map(t => t.name),
      filtered: listed.total,
      ruleTags: (rules.find(r => r.id === rule.id)?.tags || []).map(t => t.name),
      totalTags: listTags().length
    }));
  `);
  assert.equal(result.tagName, 'Teste');
  assert.deepEqual(result.txTags, ['Teste']);
  assert.equal(result.filtered, 2);
  assert.deepEqual(result.ruleTags, ['Teste']);
  assert.equal(result.totalTags, 11);
});
