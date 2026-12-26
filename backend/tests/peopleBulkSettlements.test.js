// Regressão: sugestões de acertos em Pessoas incluíam movimentos
// inelegíveis (par ligado/REFUND) e um só fazia o lote inteiro falhar
// sem associar nenhum; além disso o acerto não ligava person_id.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runScenario(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-bulk-settle-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') },
    encoding: 'utf-8'
  });
  return JSON.parse(out.trim().split('\n').at(-1));
}

test('lote de acertos: inelegível não bloqueia os restantes e liga a pessoa', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import { getPersonDetails } from './src/services/personService.js';
    import { createBulkSettlements } from './src/services/debtService.js';
    const db = initDatabase();
    const person = db.prepare("INSERT INTO people (name, type, match_keywords) VALUES ('Pessoa Sintetica', 'PERSON', 'pessoa sintetica')").run().lastInsertRowid;
    const account = db.prepare("INSERT INTO accounts (name, type) VALUES ('Banco Sintetico', 'BANK')").run().lastInsertRowid;
    const ins = db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, ?, ?, ?, ?)");
    const ids = [];
    for (let i = 0; i < 5; i += 1) {
      ids.push(Number(ins.run(account, '2026-11-0' + (i + 1), 5000,
        'TRF.IMED. DE PESSOA SINTETICA-' + i, i === 2 ? 'REFUND' : 'INCOME').lastInsertRowid));
    }
    db.prepare('UPDATE transactions SET linked_transaction_id = ? WHERE id = ?').run(ids[0], ids[2]);
    const suggestions = getPersonDetails(person).suggested_transactions.map((t) => t.id);
    const res = createBulkSettlements({ person_id: person, transactionIds: ids });
    const linked = db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE person_id = ?').get(person).n;
    const settlements = db.prepare('SELECT COUNT(*) AS n FROM debt_settlements WHERE person_id = ?').get(person).n;
    const after = getPersonDetails(person);
    console.log(JSON.stringify({
      suggestions: suggestions.length,
      suggestionHasIneligible: suggestions.includes(ids[2]),
      createdCount: res.createdCount,
      skippedCount: res.skippedCount,
      linked,
      settlements,
      linkedListed: after.linked_transactions.length,
      suggestionsAfter: after.suggested_transactions.length
    }));
  `);
  assert.equal(result.suggestions, 4);
  assert.equal(result.suggestionHasIneligible, false);
  assert.equal(result.createdCount, 4);
  assert.equal(result.skippedCount, 1);
  assert.equal(result.linked, 4);
  assert.equal(result.settlements, 4);
  assert.equal(result.linkedListed, 4);
  assert.equal(result.suggestionsAfter, 0);
});
