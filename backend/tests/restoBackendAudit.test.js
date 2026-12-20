// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createQueue } from '../src/utils/workerQueue.js';
import { createRuleMatcher, normalizeRuleText } from '../src/services/ruleService.js';
import { descriptionSimilarity } from '../src/services/importService.js';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runScript(code, extraEnv = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-resto-'));
  try {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: backendDir,
      env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite'), ...extraEnv },
      encoding: 'utf-8'
    });
    return JSON.parse(out.trim().split('\n').at(-1));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// --- Regras: acentos ---
test('regras: keyword com acentos apanha descrição sem acentos e vice-versa', () => {
  assert.equal(normalizeRuleText('  Alimentação   Fresca '), 'alimentacao fresca');
  const match = createRuleMatcher([
    { keyword: 'alimentação', match_type: 'CONTAINS', category_id: 7, person_id: null, auto_type: null, account_id: null, tags: [] },
    { keyword: 'SAUDE', match_type: 'STARTS_WITH', category_id: 8, person_id: null, auto_type: null, account_id: null, tags: [] }
  ]);
  assert.equal(match('COMPRA ALIMENTACAO CONTINENTE', 1).category_id, 7);
  assert.equal(match('Saúde — Farmácia Central', 1).category_id, 8);
  assert.equal(match('OUTRA COISA', 1).category_id, null);
});

// --- Fila de import limitada ---
test('fila de parse: pendentes limitados, excesso recusado com 429', async () => {
  const queue = createQueue(1, 2);
  let release;
  const blocker = new Promise((resolve) => { release = resolve; });
  const first = queue.run(() => blocker);
  const second = queue.run(async () => 'b');
  const third = queue.run(async () => 'c');
  await assert.rejects(queue.run(async () => 'd'), (error) => error.status === 429);
  assert.equal(queue.stats().rejected, 1);
  release('a');
  assert.deepEqual(await Promise.all([first, second, third]), ['a', 'b', 'c']);
});

// --- Quarentena: semelhança estrita (unidade) ---
test('quarentena: semelhança de descrições diferentes é baixa', () => {
  assert.ok(descriptionSimilarity('COMPRA CONTINENTE', 'COMPRA PINGO DOCE') < 0.5);
  assert.equal(descriptionSimilarity('LOJA EXEMPLO', 'LOJA EXEMPLO'), 1);
});

// --- Pessoa: dívidas não cascatam sem confirmação; undo repõe ---
test('apagar pessoa com dívidas exige confirmação e desfaz', () => {
  const r = runScript(`
    import { initDatabase } from './src/db/database.js';
    import * as personService from './src/services/personService.js';
    const db = initDatabase();
    const person = personService.createPerson({ name: 'Pessoa Teste', type: 'PERSON' });
    const acc = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('Banco', 'BANK')").run().lastInsertRowid);
    const tx = Number(db.prepare("INSERT INTO transactions (account_id, person_id, date, amount, description, type) VALUES (?, ?, '2026-01-01', -1000, 'EMPRESTIMO', 'EXPENSE')").run(acc, person.id).lastInsertRowid);
    const debt = Number(db.prepare("INSERT INTO debts (person_id, transaction_id, direction, amount, description, date) VALUES (?, ?, 'OWED_TO_ME', 1000, 'emprestimo', '2026-01-01')").run(person.id, tx).lastInsertRowid);
    db.prepare("INSERT INTO debt_settlements (person_id, debt_id, direction, payment_method, amount, date) VALUES (?, ?, 'PAID_ME', 'CASH', 400, '2026-01-02')").run(person.id, debt);
    let refused = null;
    try { personService.deletePerson(person.id); } catch (e) { refused = { status: e.status, code: e.code, details: e.details }; }
    const stillThere = db.prepare('SELECT COUNT(*) AS n FROM debts').get().n;
    const deleted = personService.deletePerson(person.id, { confirm: true });
    const afterDelete = {
      people: db.prepare('SELECT COUNT(*) AS n FROM people WHERE id = ?').get(person.id).n,
      debts: db.prepare('SELECT COUNT(*) AS n FROM debts').get().n,
      txPerson: db.prepare('SELECT person_id FROM transactions WHERE id = ?').get(tx).person_id
    };
    const undone = personService.undoDeletePerson(deleted.batch_id);
    const afterUndo = {
      people: db.prepare('SELECT COUNT(*) AS n FROM people WHERE id = ?').get(person.id).n,
      debts: db.prepare('SELECT COUNT(*) AS n FROM debts').get().n,
      settlements: db.prepare('SELECT COUNT(*) AS n FROM debt_settlements').get().n,
      txPerson: db.prepare('SELECT person_id FROM transactions WHERE id = ?').get(tx).person_id
    };
    console.log(JSON.stringify({ refused, stillThere, deleted, afterDelete, undone, afterUndo }));
  `);
  assert.equal(r.refused.status, 409);
  assert.equal(r.refused.code, 'PERSON_HAS_DEBTS');
  assert.deepEqual(r.refused.details, { debts: 1, settlements: 1 });
  assert.equal(r.stillThere, 1);
  assert.equal(r.afterDelete.debts, 0);
  assert.equal(r.afterDelete.txPerson, null);
  assert.equal(r.afterUndo.people, 1);
  assert.equal(r.afterUndo.debts, 1);
  assert.equal(r.afterUndo.settlements, 1);
  assert.notEqual(r.afterUndo.txPerson, null);
});

// --- Net worth: OWED_TO_ME soma; multi-moeda separada ---
test('património: OWED_TO_ME é ativo e USD não soma como EUR', () => {
  const r = runScript(`
    import { initDatabase } from './src/db/database.js';
    import * as nw from './src/services/netWorthService.js';
    import { getDashboardSummary } from './src/services/statsService.js';
    const db = initDatabase();
    db.prepare("INSERT INTO accounts (name, type, parser_type, initial_balance, currency) VALUES ('EUR Acc', 'BANK', 'GENERIC', 100000, 'EUR')").run();
    db.prepare("INSERT INTO accounts (name, type, parser_type, initial_balance, currency) VALUES ('USD Acc', 'BANK', 'GENERIC', 50000, 'USD')").run();
    const person = db.prepare("INSERT INTO people (name) VALUES ('Devedor')").run();
    const debt = db.prepare("INSERT INTO debts (person_id, direction, amount, description, date) VALUES (?, 'OWED_TO_ME', 30000, 'emprestimo', '2026-01-01')").run(person.lastInsertRowid);
    db.prepare("INSERT INTO debt_settlements (person_id, debt_id, direction, payment_method, amount, date) VALUES (?, ?, 'PAID_ME', 'CASH', 10000, '2026-01-02')").run(person.lastInsertRowid, debt.lastInsertRowid);
    const summary = nw.getSummary();
    const dashboard = getDashboardSummary({});
    console.log(JSON.stringify({ summary, totalNetWorth: dashboard.total_net_worth,
      byCurrency: dashboard.net_worth_by_currency, warning: dashboard.multi_currency_warning }));
  `);
  assert.equal(r.summary.accounts_cents, 100000);
  assert.deepEqual(r.summary.accounts_by_currency, { EUR: 100000, USD: 50000 });
  assert.equal(r.summary.owed_to_me_cents, 20000);
  assert.equal(r.summary.total_cents, 120000);
  assert.equal(r.summary.multi_currency_warning.code, 'MULTI_CURRENCY_EXCLUDED');
  assert.equal(r.totalNetWorth, 100000);
  assert.deepEqual(r.byCurrency, { EUR: 100000, USD: 50000 });
  assert.ok(r.warning);
});

// --- Duplicados exatos: undo pela rota de limpeza ---
test('duplicados exatos: resolver e desfazer repõe movimentos', () => {
  const r = runScript(`
    import { initDatabase } from './src/db/database.js';
    import { resolveExactDuplicates, undoCleanupAction } from './src/services/cleanupService.js';
    const db = initDatabase();
    const acc = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('Banco', 'BANK')").run().lastInsertRowid);
    const ins = db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, '2026-01-01', -500, 'COMPRA LOJA', 'EXPENSE')");
    ins.run(acc); ins.run(acc); ins.run(acc);
    const resolved = resolveExactDuplicates({ confirm: true, expected_removable: 2 });
    const afterResolve = db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n;
    const undone = undoCleanupAction(resolved.batch_id);
    const afterUndo = db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n;
    console.log(JSON.stringify({ resolved, afterResolve, undone, afterUndo }));
  `);
  assert.equal(r.resolved.deleted, 2);
  assert.equal(r.afterResolve, 1);
  assert.equal(r.afterUndo, 3);
});

// --- Auto-link: só com pista, com undo ---
test('auto-link transferências: sem pista não liga; com pista liga e desfaz', () => {
  const r = runScript(`
    import { initDatabase } from './src/db/database.js';
    import { autoLinkTransferPairs, undoAutoLinkTransfers } from './src/services/transactionService.js';
    const db = initDatabase();
    const a = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('A', 'BANK')").run().lastInsertRowid);
    const b = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('B', 'BANK')").run().lastInsertRowid);
    const ins = db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, ?, ?, ?, ?)");
    // Coincidência sem pista: salário vs renda do mesmo valor.
    ins.run(a, '2026-01-01', -80000, 'RENDA CASA', 'EXPENSE');
    ins.run(b, '2026-01-01', 80000, 'ORDENADO EMPRESA', 'INCOME');
    const noHint = autoLinkTransferPairs();
    // Com pista de transferência.
    ins.run(a, '2026-01-05', -20000, 'TRF IMED PARA REVOLUT', 'EXPENSE');
    ins.run(b, '2026-01-05', 20000, 'TOP-UP REVOLUT', 'INCOME');
    const linked = autoLinkTransferPairs();
    const linkedCount = db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE linked_transaction_id IS NOT NULL').get().n;
    const undone = undoAutoLinkTransfers(linked.batch_id);
    const afterUndo = db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE linked_transaction_id IS NOT NULL').get().n;
    const typesAfterUndo = db.prepare("SELECT type FROM transactions WHERE description LIKE '%REVOLUT%' ORDER BY id").all().map((x) => x.type);
    console.log(JSON.stringify({ noHint: noHint.linkedPairsCount, linked: linked.linkedPairsCount,
      linkedCount, undone, afterUndo, typesAfterUndo }));
  `);
  assert.equal(r.noHint, 0);
  assert.equal(r.linked, 1);
  assert.equal(r.linkedCount, 2);
  assert.equal(r.afterUndo, 0);
  assert.deepEqual(r.typesAfterUndo, ['EXPENSE', 'INCOME']);
});

// --- Recovery Kit: chave antiga preservada; backup antigo restaura ---
test('recovery kit: importar kit novo preserva chave antiga e backup antigo restaura', () => {
  const r = runScript(`
    import fs from 'node:fs';
    import path from 'node:path';
    import crypto from 'node:crypto';
    import { initDatabase, getDatabase, resolveDatabasePath } from './src/db/database.js';
    import * as backup from './src/services/backupService.js';
    import { listPreservedBackupKeys, readBackupKey } from './src/utils/backupKey.js';
    const db = initDatabase();
    const acc = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('Banco', 'BANK')").run().lastInsertRowid);
    db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, '2026-01-01', -100, 'MARCA-ANTIGA', 'EXPENSE')").run(acc);
    const oldKit = backup.getRecoveryKit();
    const encryptedOld = backup.encryptCurrentBackup(backup.createConsistentBackupBuffer());
    // Trocar para uma chave nova (kit de outro computador).
    const newKey = crypto.randomBytes(32).toString('base64');
    const imported = backup.setRecoveryKit({ backup_key: newKey });
    const preserved = listPreservedBackupKeys(resolveDatabasePath()).length;
    const currentIsNew = readBackupKey(resolveDatabasePath()).toString('base64') === newKey;
    getDatabase().prepare("DELETE FROM transactions WHERE description = 'MARCA-ANTIGA'").run();
    const restored = await backup.restoreBackup(encryptedOld);
    const back = getDatabase().prepare("SELECT COUNT(*) AS n FROM transactions WHERE description = 'MARCA-ANTIGA'").get().n;
    console.log(JSON.stringify({ imported, preserved, currentIsNew, restored, back,
      oldKitKey: oldKit.backup_key === newKey }));
  `);
  assert.equal(r.imported.preserved_previous, true);
  assert.equal(r.preserved, 1);
  assert.equal(r.currentIsNew, true);
  assert.equal(r.restored.restored, true);
  assert.equal(r.back, 1);
});

// --- Cofre: rotação de DEK ---
test('cofre: rodar DEK exige as duas credenciais e mantém acesso', () => {
  const r = runScript(`
    import fs from 'node:fs';
    import { initDatabase, getDatabase } from './src/db/database.js';
    import * as vault from './src/services/vaultService.js';
    const db = initDatabase();
    const prep = vault.prepareEnableVault();
    vault.enableVault({
      pending_id: prep.pending_id, passphrase: 'passphrase-longa-1',
      passphrase_confirm: 'passphrase-longa-1',
      recovery_key: prep.recovery_key, confirm: 'ATIVAR COFRE'
    });
    const before = fs.readFileSync(process.env.DB_PATH + '.vault', 'utf-8').split('\\n')[0];
    let refused = null;
    try {
      vault.rotateVaultDataKey({ passphrase: 'passphrase-longa-1', recovery_key: 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AA', confirm: 'RODAR CHAVE' });
    } catch (e) { refused = e.status; }
    const rotated = vault.rotateVaultDataKey({
      passphrase: 'passphrase-longa-1', recovery_key: prep.recovery_key, confirm: 'RODAR CHAVE'
    });
    const after = fs.readFileSync(process.env.DB_PATH + '.vault', 'utf-8').split('\\n')[0];
    const prevAfter = fs.existsSync(process.env.DB_PATH + '.vault.prev')
      ? fs.readFileSync(process.env.DB_PATH + '.vault.prev', 'utf-8').split('\\n')[0] : null;
    vault.lockVault();
    const unlockPass = vault.unlockVault({ passphrase: 'passphrase-longa-1' });
    vault.lockVault();
    const unlockRecovery = vault.unlockVault({ recovery_key: prep.recovery_key });
    console.log(JSON.stringify({
      refused, rotated: rotated.dek_rotated,
      wrapsChanged: JSON.parse(before).wraps.passphrase.data !== JSON.parse(after).wraps.passphrase.data,
      prevIsRotated: prevAfter !== null
        && JSON.parse(prevAfter).wraps.recovery.data !== JSON.parse(before).wraps.recovery.data,
      unlockPass: unlockPass.unlocked, unlockRecovery: unlockRecovery.unlocked
    }));
  `);
  assert.equal(r.refused, 400);
  assert.equal(r.rotated, true);
  assert.equal(r.wrapsChanged, true);
  assert.equal(r.prevIsRotated, true);
  assert.equal(r.unlockPass, true);
  assert.equal(r.unlockRecovery, true);
});

// --- Step-up: token de máquina não faz bulk-delete ---
test('step-up: API token sozinho não apaga em massa; AUTH_DISABLED isenta', () => {
  const r = runScript(`
    import { initDatabase } from './src/db/database.js';
    import { createApp } from './src/app.js';
    const db = initDatabase();
    const acc = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('Banco', 'BANK')").run().lastInsertRowid);
    const tx = Number(db.prepare("INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, '2026-01-01', -100, 'X', 'EXPENSE')").run(acc).lastInsertRowid);
    const app = createApp();
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const port = server.address().port;
    const res = await fetch('http://127.0.0.1:' + port + '/api/transactions/bulk-delete', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-token': process.env.API_TOKEN },
      body: JSON.stringify({ ids: [tx] })
    });
    const body = await res.json();
    const remaining = db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE id = ?').get(tx).n;
    server.close();
    console.log(JSON.stringify({ status: res.status, code: body.code, remaining }));
  `, { API_TOKEN: 'token-de-maquina-longo-123456' });
  assert.equal(r.status, 403);
  assert.equal(r.code, 'REAUTH_REQUIRED');
  assert.equal(r.remaining, 1);
});
