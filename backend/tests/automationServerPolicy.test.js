// Política de automação imposta no servidor: cliente não levanta tetos
// nem altera movimento bloqueado (categoria, pessoa ou tags).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-policy-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const org = await import('../src/services/organizationService.js');
const { riskDecision } = await import('../src/services/calibratedAutomationService.js');

test('allow_large_amount do cliente não levanta o teto de 500 EUR', () => {
  assert.equal(riskDecision('MERCHANT_EXPENSE', -60000, 98, { allowLarge: true }).auto, false);
});

test('apply não altera pessoa/tags de movimento bloqueado', () => {
  const db = initDatabase();
  const acc = Number(db.prepare("INSERT INTO accounts (name, type, initial_balance) VALUES ('Conta', 'BANK', 0)").run().lastInsertRowid);
  db.prepare("INSERT OR IGNORE INTO categories (name, type) VALUES ('Supermercado', 'EXPENSE')").run();
  const cat = db.prepare("SELECT id FROM categories WHERE name = 'Supermercado'").get().id;
  const person = Number(db.prepare("INSERT INTO people (name) VALUES ('Pessoa Teste')").run().lastInsertRowid);
  const tag = Number(db.prepare("INSERT INTO tags (name) VALUES ('teste')").run().lastInsertRowid);
  const tx = Number(db.prepare(`INSERT INTO transactions
    (account_id, date, amount, description, type, is_locked)
    VALUES (?, '2026-01-04', -1000, 'COMPRA TESTE', 'EXPENSE', 1)`).run(acc).lastInsertRowid);
  const result = org.applyOrganizationSuggestions({
    items: [{ transaction_id: tx, category_id: cat, person_id: person, tag_ids: [tag] }]
  });
  const row = db.prepare('SELECT category_id, person_id FROM transactions WHERE id = ?').get(tx);
  assert.equal(row.category_id, null);
  assert.equal(row.person_id, null);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM transaction_tags WHERE transaction_id = ?').get(tx).n, 0);
  assert.equal(result.applied, 0);
  assert.equal(result.skipped_locked, 1);
});
