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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-dup-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') },
    encoding: 'utf-8'
  });
  return JSON.parse(out.trim().split('\n').at(-1));
}

const SETUP = `
  import { initDatabase } from './src/db/database.js';
  import * as org from './src/services/organizationService.js';
  const db = initDatabase();
  const account = db.prepare("INSERT INTO accounts (name, type) VALUES ('Conta Sintética', 'BANK')").run().lastInsertRowid;
  const insert = db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, ?, ?, ?, 'EXPENSE')");
  const count = () => db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n;
`;

test('duplicados: ver par, manter ambos persistente, apagar escolhido com undo', () => {
  const result = runScenario(`
    ${SETUP}
    const a1 = Number(insert.run(account, '2026-01-10', -3000, 'COMPRA LOJA EXEMPLO').lastInsertRowid);
    const a2 = Number(insert.run(account, '2026-01-10', -3000, 'COMPRA LOJA EXEMPLO').lastInsertRowid);
    const b1 = Number(insert.run(account, '2026-02-10', -1500, 'COMPRA CAFE EXEMPLO').lastInsertRowid);
    const b2 = Number(insert.run(account, '2026-02-11', -1500, 'COMPRA CAFE EXEMPLO').lastInsertRowid);
    const before = org.getOrganizationSuggestions().duplicates;
    const dismissed = org.dismissDuplicate({ transaction_ids: [a1, a2] });
    const afterDismiss = org.getOrganizationSuggestions().duplicates;
    const resolved = org.resolveDuplicates({ items: [{ keep_id: b1, delete_id: b2 }] });
    const afterDelete = count();
    org.undoDuplicateAction(resolved.batch_id);
    const afterUndo = count();
    const restored = db.prepare('SELECT id FROM transactions WHERE id = ?').get(b2);
    let arbitraryError = null;
    try { org.resolveDuplicates({ items: [{ keep_id: a1, delete_id: b1 }] }); } catch (e) { arbitraryError = e.status || e.message; }
    console.log(JSON.stringify({ before, dismissed, afterDismiss: afterDismiss.length, afterDelete, afterUndo, restored: Boolean(restored), arbitraryError, a1, a2 }));
  `);
  assert.equal(result.before.length, 2);
  assert.equal(result.before[0].transactions.length, 2);
  assert.ok(result.before.some((d) => d.confidence >= 0.95 && d.exact_description));
  assert.equal(result.afterDismiss, 1);
  assert.equal(result.afterDelete, 3);
  assert.equal(result.afterUndo, 4);
  assert.equal(result.restored, true);
  assert.ok(result.arbitraryError);
});

test('falsos duplicados: viagens repetidas (Tmp) em datas diferentes não são duplicados', () => {
  const result = runScenario(`
    ${SETUP}
    const tmp1 = Number(insert.run(account, '2026-05-04', -140, 'Tmp').lastInsertRowid);
    const tmp2 = Number(insert.run(account, '2026-05-06', -140, 'Tmp').lastInsertRowid);
    insert.run(account, '2026-05-06', -140, 'Tmp Porto');
    insert.run(account, '2026-05-07', -140, 'Tmp');
    insert.run(account, '2026-05-08', -140, 'Tmp Porto');
    insert.run(account, '2026-08-17', -420, 'Tmp');
    insert.run(account, '2026-08-18', -420, 'Tmp Porto');
    insert.run(account, '2026-08-19', -420, 'Tmp Porto');
    insert.run(account, '2026-08-20', -420, 'Tmp');
    // Duplicado real: mesmo dia, descrição exata, fora de rotina.
    const real1 = Number(insert.run(account, '2026-03-10', -3000, 'COMPRA LOJA EXEMPLO').lastInsertRowid);
    const real2 = Number(insert.run(account, '2026-03-10', -3000, 'COMPRA LOJA EXEMPLO').lastInsertRowid);
    const real3 = Number(insert.run(account, '2026-03-10', -3000, 'COMPRA LOJA EXEMPLO').lastInsertRowid);
    const duplicates = org.getOrganizationSuggestions().duplicates;
    let tmpError = null;
    try { org.resolveDuplicates({ items: [{ keep_id: tmp1, delete_id: tmp2 }] }); } catch (e) { tmpError = e.status || e.message; }
    console.log(JSON.stringify({ duplicates, tmpError, real: [real1, real2, real3], total: count() }));
  `);
  // Nenhum par Tmp; só o duplicado real, com pares únicos (3 iguais = 1 par).
  assert.equal(result.duplicates.length, 1);
  assert.ok(result.duplicates[0].confidence >= 0.95 && result.duplicates[0].exact_description);
  assert.equal(result.duplicates[0].days_apart, 0);
  const pairedIds = result.duplicates.flatMap((d) => d.transaction_ids);
  assert.equal(new Set(pairedIds).size, pairedIds.length);
  assert.ok(result.tmpError);
  assert.equal(result.total, 12);
});

test('recorrentes: criar sem duplicar, ignorar persistente, ver movimentos', () => {
  const result = runScenario(`
    ${SETUP}
    insert.run(account, '2026-01-05', -999, 'SPOTIFY EXEMPLO');
    insert.run(account, '2026-02-05', -999, 'SPOTIFY EXEMPLO');
    insert.run(account, '2026-03-05', -999, 'SPOTIFY EXEMPLO');
    insert.run(account, '2026-01-07', -2000, 'GINASIO EXEMPLO');
    insert.run(account, '2026-02-07', -2000, 'GINASIO EXEMPLO');
    insert.run(account, '2026-03-07', -2000, 'GINASIO EXEMPLO');
    const before = org.getOrganizationSuggestions().recurring_candidates;
    const spotify = before.find((c) => c.keyword.includes('SPOTIFY'));
    const created = org.createRecurringFromCandidate({ keyword: spotify.keyword });
    let again = null;
    try { again = org.createRecurringFromCandidate({ keyword: spotify.keyword }); } catch (e) { again = { error: e.status || e.message }; }
    const recurringCount = db.prepare('SELECT COUNT(*) AS n FROM recurring_payments').get().n;
    const gym = before.find((c) => c.keyword.includes('GINASIO'));
    org.dismissRecurring({ keyword: gym.keyword });
    const after = org.getOrganizationSuggestions().recurring_candidates;
    console.log(JSON.stringify({ before, created, recurringCount, after: after.length }));
  `);
  assert.equal(result.before.length, 2);
  assert.ok(result.before[0].transactions.length >= 3);
  assert.equal(result.created.created, true);
  assert.equal(result.recurringCount, 1);
  assert.equal(result.after, 0);
});
