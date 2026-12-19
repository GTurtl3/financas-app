// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runScenario(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-people-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') },
    encoding: 'utf-8'
  });
  return JSON.parse(out.trim().split('\n').at(-1));
}

test('bulk de perfis acima de 100, desfazer e paginação de associáveis', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import { bulkCreateProfiles, undoBulkCreateProfiles, getLinkableTransactionsForPerson, linkTransactionsToPerson } from './src/services/personService.js';
    const db = initDatabase();
    const items = Array.from({ length: 250 }, (_, i) => ({ name: 'Entidade Sintética ' + i, type: 'ENTITY' }));
    const created = bulkCreateProfiles({ items });
    const countAfterCreate = db.prepare('SELECT COUNT(*) AS n FROM people').get().n;
    const account = db.prepare("INSERT INTO accounts (name, type) VALUES ('Conta Sintética', 'BANK')").run().lastInsertRowid;
    const insert = db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, '2026-01-01', -100, 'ENTIDADE SINTETICA', 'EXPENSE')");
    const txIds = [];
    for (let i = 0; i < 150; i += 1) txIds.push(Number(insert.run(account).lastInsertRowid));
    const page1 = getLinkableTransactionsForPerson(created.created[0].id, 'ENTIDADE', { limit: 100, offset: 0 });
    const page2 = getLinkableTransactionsForPerson(created.created[0].id, 'ENTIDADE', { limit: 100, offset: 100 });
    const linked = linkTransactionsToPerson(created.created[0].id, { transactionIds: txIds });
    const undone = undoBulkCreateProfiles(created.batch_id);
    const countAfterUndo = db.prepare('SELECT COUNT(*) AS n FROM people').get().n;
    console.log(JSON.stringify({ createdCount: created.createdCount, countAfterCreate, page1: page1.items.length, hasMore: page1.has_more, page2: page2.items.length, linked, undone, countAfterUndo }));
  `);
  assert.equal(result.createdCount, 250);
  assert.equal(result.countAfterCreate, 250);
  assert.equal(result.page1, 100);
  assert.equal(result.hasMore, true);
  assert.equal(result.page2, 50);
  assert.equal(result.linked.linkedCount, 150);
  // perfil com movimentos associados é mantido no desfazer; os outros 249 saem
  assert.equal(result.undone.undone, 249);
  assert.equal(result.undone.kept, 1);
  assert.equal(result.countAfterUndo, 1);
});
