// Testes das correções backend da auditoria de 22 dez 2026.
// Cenários com BD correm em processo filho com DB_PATH temporário próprio.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertDesktopLocalRequest } from '../src/services/databaseDeletionService.js';
import { createRateLimiter } from '../src/middleware/rateLimit.js';
import { formatRecoveryKey, decodeRecoveryKey, generateRecoveryKeyBytes } from '../src/utils/vaultCrypto.js';
import { parseFlexibleDate } from '../src/utils/numberAndDate.js';
import { parseDateWithFormat } from '../src/utils/universalImport.js';
import { parseRevolutRows } from '../src/utils/parsers/revolutParser.js';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runScenario(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-audit22-'));
  try {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: backendDir,
      env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') },
      encoding: 'utf-8',
      timeout: 60000
    });
    return JSON.parse(out.trim().split('\n').at(-1));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('P1-1 apagar BD exige socket loopback real', () => {
  const base = { headers: { host: 'localhost:3000' }, protocol: 'http' };
  assert.throws(
    () => assertDesktopLocalRequest({ ...base, socket: { remoteAddress: '192.168.1.50' } }),
    (e) => e.status === 403
  );
  assert.throws(
    () => assertDesktopLocalRequest({ ...base, socket: {} }),
    (e) => e.status === 403
  );
  assertDesktopLocalRequest({ ...base, socket: { remoteAddress: '127.0.0.1' } });
  assertDesktopLocalRequest({ ...base, socket: { remoteAddress: '::ffff:127.0.0.1' } });
  assertDesktopLocalRequest({ ...base, socket: { remoteAddress: '::1' } });
});

test('P3 rate-limit: alias /api/v1 partilha o teto de /api', () => {
  const limiter = createRateLimiter({ max: 2, windowMs: 60000 });
  const call = (baseUrl) => {
    let error = null;
    limiter(
      { baseUrl, path: '/imports', ip: '127.0.0.1', socket: {} },
      { setHeader() {} },
      (e) => { error = e || null; }
    );
    return error?.status || 200;
  };
  assert.equal(call('/api'), 200);
  assert.equal(call('/api/v1'), 200);
  assert.equal(call('/api/v1'), 429);
});

test('P3 Recovery Key com checksum; formato legado continua aceite', () => {
  const bytes = generateRecoveryKeyBytes();
  const formatted = formatRecoveryKey(bytes);
  assert.deepEqual(decodeRecoveryKey(formatted), bytes);
  const corrupted = (formatted[0] === 'A' ? 'B' : 'A') + formatted.slice(1);
  assert.throws(() => decodeRecoveryKey(corrupted));
  // Legado: 32 bytes em base32 sem checksum (52 chars).
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0; let value = 0; let legacy = '';
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { legacy += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) legacy += alphabet[(value << (5 - bits)) & 31];
  assert.equal(legacy.length, 52);
  assert.deepEqual(decodeRecoveryKey(legacy), bytes);
});

test('P3 datas impossíveis rejeitadas por linha; Revolut respeita moeda da conta', () => {
  assert.equal(parseFlexibleDate('31/02/2026'), null);
  assert.equal(parseFlexibleDate('29/02/2024'), '2024-02-29');
  assert.equal(parseDateWithFormat('31/02/2026', 'DMY'), null);
  assert.equal(parseDateWithFormat('20260231', 'YMD'), null);
  const rows = [
    ['Type', 'Product', 'Started Date', 'Completed Date', 'Description', 'Amount', 'Fee', 'Currency', 'State', 'Balance'],
    ['CARD_PAYMENT', 'Current', '2026-01-05 10:00:00', '2026-01-05 10:00:00', 'Compra USD', '-10.00', '0', 'USD', 'COMPLETED', '90.00'],
    ['CARD_PAYMENT', 'Current', '2026-01-06 10:00:00', '2026-01-06 10:00:00', 'Compra EUR', '-20.00', '0', 'EUR', 'COMPLETED', '70.00']
  ];
  assert.equal(parseRevolutRows(rows, 'USD').movements.length, 1);
  assert.equal(parseRevolutRows(rows, 'USD').movements[0].description, 'Compra USD');
  assert.equal(parseRevolutRows(rows).movements[0].description, 'Compra EUR');
});

test('P1-4 movimento retroativo criado após extrato mexe no saldo', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import * as accountRepo from './src/repositories/accountRepository.js';
    import { createTransaction } from './src/services/transactionService.js';
    const db = initDatabase();
    const acc = Number(db.prepare("INSERT INTO accounts (name, type, initial_balance) VALUES ('Banco', 'BANK', 0)").run().lastInsertRowid);
    createTransaction({ account_id: acc, date: '2026-01-10', amount: 100000, description: 'Salário', type: 'INCOME' });
    accountRepo.recordStatementBalance(acc, 100000, '2026-01-31');
    const before = accountRepo.findByIdWithBalance(acc).current_balance;
    createTransaction({ account_id: acc, date: '2026-01-15', amount: -5000, description: 'Retroativo', type: 'EXPENSE' });
    const after = accountRepo.findByIdWithBalance(acc).current_balance;
    console.log(JSON.stringify({ before, after }));
  `);
  assert.equal(result.before, 100000);
  assert.equal(result.after, 95000);
});

test('P1-2 merge com extrato não perde saldo e undo repõe extratos', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import * as accountRepo from './src/repositories/accountRepository.js';
    import { createTransaction } from './src/services/transactionService.js';
    import { mergeAccounts, undoCleanupAction } from './src/services/cleanupService.js';
    const db = initDatabase();
    const src = Number(db.prepare("INSERT INTO accounts (name, type, initial_balance) VALUES ('Origem', 'BANK', 0)").run().lastInsertRowid);
    const dst = Number(db.prepare("INSERT INTO accounts (name, type, initial_balance) VALUES ('Destino', 'BANK', 0)").run().lastInsertRowid);
    createTransaction({ account_id: src, date: '2026-01-10', amount: 30000, description: 'A', type: 'INCOME' });
    createTransaction({ account_id: dst, date: '2026-01-10', amount: 70000, description: 'B', type: 'INCOME' });
    accountRepo.recordStatementBalance(src, 30000, '2026-01-31');
    accountRepo.recordStatementBalance(dst, 70000, '2026-01-31');
    const merged = mergeAccounts({ source_id: src, target_id: dst });
    const mergedBalance = accountRepo.findByIdWithBalance(dst).current_balance;
    undoCleanupAction(merged.batch_id);
    const srcAfter = accountRepo.findByIdWithBalance(src);
    const dstAfter = accountRepo.findByIdWithBalance(dst);
    console.log(JSON.stringify({
      mergedBalance,
      srcStatement: srcAfter.statement_balance, dstStatement: dstAfter.statement_balance,
      srcBalance: srcAfter.current_balance, dstBalance: dstAfter.current_balance
    }));
  `);
  assert.equal(result.mergedBalance, 100000);
  assert.equal(result.srcStatement, 30000);
  assert.equal(result.dstStatement, 70000);
  assert.equal(result.srcBalance, 30000);
  assert.equal(result.dstBalance, 70000);
});

test('P2-5 multi-moeda: totais principais só EUR com split por moeda', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import { createTransaction } from './src/services/transactionService.js';
    import { getDashboardSummary } from './src/services/statsService.js';
    import { periodReport } from './src/services/reportService.js';
    import { createPosition, listPositions } from './src/services/investmentService.js';
    import { createSnapshot } from './src/services/netWorthService.js';
    const db = initDatabase();
    const eur = Number(db.prepare("INSERT INTO accounts (name, type, currency) VALUES ('EUR', 'BANK', 'EUR')").run().lastInsertRowid);
    const usd = Number(db.prepare("INSERT INTO accounts (name, type, currency) VALUES ('USD', 'BANK', 'USD')").run().lastInsertRowid);
    const month = new Date().toISOString().slice(0, 7);
    createTransaction({ account_id: eur, date: month + '-05', amount: -10000, description: 'EUR despesa', type: 'EXPENSE' });
    createTransaction({ account_id: usd, date: month + '-05', amount: -99900, description: 'USD despesa', type: 'EXPENSE' });
    createPosition({ symbol: 'AAA', name: 'A', quantity: 1, avg_cost_cents: 10000, current_price_cents: 10000, currency: 'EUR' });
    createPosition({ symbol: 'BBB', name: 'B', quantity: 1, avg_cost_cents: 50000, current_price_cents: 50000, currency: 'USD' });
    const dash = getDashboardSummary({ month });
    const report = periodReport(Number(month.slice(0, 4)), Number(month.slice(5, 7)));
    const positions = listPositions();
    const snapshot = createSnapshot(month + '-28');
    const components = snapshot.accounts_cents + snapshot.investments_cents + snapshot.assets_cents
      + snapshot.owed_to_me_cents - snapshot.debts_cents - snapshot.liabilities_cents;
    console.log(JSON.stringify({
      dashExpense: dash.current_month.expense,
      dashWarning: Boolean(dash.multi_currency_warning),
      reportExpense: report.expenses_cents,
      reportUsd: report.totals_by_currency.USD.expenses_cents,
      positionsTotal: positions.totals.value_cents,
      positionsUsd: positions.totals.value_by_currency.USD,
      snapshotTotal: snapshot.total_cents, components
    }));
  `);
  assert.equal(result.dashExpense, 10000);
  assert.equal(result.dashWarning, true);
  assert.equal(result.reportExpense, 10000);
  assert.equal(result.reportUsd, 99900);
  assert.equal(result.positionsTotal, 10000);
  assert.equal(result.positionsUsd, 50000);
  assert.equal(result.snapshotTotal, result.components);
});

test('P2-6/P2-13 undo repõe ligação e referências; link inválido recusado', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import { createTransaction, linkTransactions, deleteTransaction } from './src/services/transactionService.js';
    import { undoAuditEntry, listAudit } from './src/services/auditService.js';
    const db = initDatabase();
    const a = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('A', 'BANK')").run().lastInsertRowid);
    const b = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('B', 'BANK')").run().lastInsertRowid);
    const out = createTransaction({ account_id: a, date: '2026-01-10', amount: -5000, description: 'Sai', type: 'TRANSFER' });
    const inn = createTransaction({ account_id: b, date: '2026-01-10', amount: 5000, description: 'Entra', type: 'TRANSFER' });
    const bad = createTransaction({ account_id: b, date: '2026-01-11', amount: 7000, description: 'Outro', type: 'INCOME' });
    let mismatchStatus = null;
    try { linkTransactions(out.id, bad.id, 'TRANSFER'); } catch (e) { mismatchStatus = e.status; }
    linkTransactions(out.id, inn.id, 'TRANSFER');
    let relinkStatus = null;
    try { linkTransactions(out.id, bad.id, 'TRANSFER'); } catch (e) { relinkStatus = e.status; }
    const person = Number(db.prepare("INSERT INTO people (name, type) VALUES ('Pessoa', 'PERSON')").run().lastInsertRowid);
    const debt = Number(db.prepare("INSERT INTO debts (person_id, direction, amount, description, date, transaction_id) VALUES (?, 'OWED_TO_ME', 5000, 'Teste', '2026-01-10', ?)").run(person, out.id).lastInsertRowid);
    deleteTransaction(out.id);
    const entry = listAudit(5).find((e) => e.action === 'TRANSACTION_DELETE');
    const undone = undoAuditEntry(entry.id);
    const restored = db.prepare('SELECT linked_transaction_id FROM transactions WHERE id = ?')
      .get(undone.restored_transaction_id);
    const partner = db.prepare('SELECT linked_transaction_id FROM transactions WHERE id = ?').get(inn.id);
    const debtAfter = db.prepare('SELECT transaction_id FROM debts WHERE id = ?').get(debt);
    console.log(JSON.stringify({
      mismatchStatus, relinkStatus,
      linked: restored?.linked_transaction_id, innId: inn.id,
      partnerLinked: partner?.linked_transaction_id, restoredId: undone.restored_transaction_id,
      debtTx: debtAfter.transaction_id
    }));
  `);
  assert.ok(result.mismatchStatus >= 400 && result.mismatchStatus < 500);
  assert.ok(result.relinkStatus >= 400 && result.relinkStatus < 500);
  assert.equal(result.linked, result.innId);
  assert.equal(result.partnerLinked, result.restoredId);
  assert.equal(result.debtTx, result.restoredId);
});

test('P2-8 integridade de dívidas e acertos', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import { createTransaction } from './src/services/transactionService.js';
    import * as debts from './src/services/debtService.js';
    const db = initDatabase();
    const acc = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('Banco', 'BANK')").run().lastInsertRowid);
    const person = Number(db.prepare("INSERT INTO people (name, type) VALUES ('Pessoa', 'PERSON')").run().lastInsertRowid);
    const tx = createTransaction({ account_id: acc, date: '2026-01-10', amount: -10000, description: 'Jantar', type: 'EXPENSE', person_id: person });
    const status = (fn) => { try { fn(); return 200; } catch (e) { return e.status; } };
    const splitNull = status(() => debts.splitTransaction({ transaction_id: tx.id, splits: [null] }));
    const wrongDirection = status(() => debts.splitTransaction({
      transaction_id: tx.id, splits: [{ person_id: person, amount: 5000, direction: 'I_OWE' }] }));
    const created = debts.splitTransaction({
      transaction_id: tx.id, splits: [{ person_id: person, amount: 6000, direction: 'OWED_TO_ME' }] });
    const debtId = created[0].id;
    const settleTx = createTransaction({ account_id: acc, date: '2026-01-12', amount: 6000, description: 'Pagou', type: 'INCOME', person_id: person });
    const settlement = debts.createSettlement({ person_id: person, debt_id: debtId, transaction_id: settleTx.id, amount: 6000, payment_method: 'BANK_TRANSFER' });
    const typeAfterSettle = db.prepare('SELECT type FROM transactions WHERE id = ?').get(settleTx.id).type;
    const deleteWithSettlements = status(() => debts.deleteDebt(debtId));
    const shrinkBelowSettled = status(() => debts.updateDebt(debtId, { amount: 1000 }));
    debts.deleteSettlement(settlement.id);
    const typeAfterDelete = db.prepare('SELECT type FROM transactions WHERE id = ?').get(settleTx.id).type;
    const cash = debts.createSettlement({ person_id: person, debt_id: debtId, amount: 6000,
      payment_method: 'CASH', direction: 'PAID_ME', date: '2026-01-13', reflect_in_cash_account: true });
    const cashTx = db.prepare('SELECT person_id FROM transactions WHERE id = ?').get(cash.transaction_id);
    console.log(JSON.stringify({
      splitNull, wrongDirection, typeAfterSettle, deleteWithSettlements,
      shrinkBelowSettled, typeAfterDelete, cashPerson: cashTx?.person_id, person
    }));
  `);
  assert.equal(result.splitNull, 400);
  assert.ok(result.wrongDirection >= 400 && result.wrongDirection < 500);
  assert.equal(result.typeAfterSettle, 'DEBT_SETTLEMENT');
  assert.ok(result.deleteWithSettlements >= 400 && result.deleteWithSettlements < 500);
  assert.ok(result.shrinkBelowSettled >= 400 && result.shrinkBelowSettled < 500);
  assert.equal(result.typeAfterDelete, 'INCOME');
  assert.equal(result.cashPerson, result.person);
});

test('P2-9/P2-10 tetos e input malformado devolvem 400, não 500', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import { createLoan } from './src/services/loanService.js';
    import { createRecurring } from './src/services/planningService.js';
    import { createPerson } from './src/services/personService.js';
    import { createCategory } from './src/services/categoryService.js';
    import { createGoal } from './src/services/goalService.js';
    import { listTransactions, bulkDeleteTransactions } from './src/services/transactionService.js';
    import { saveImportProfile, resolveQuarantineItem } from './src/services/importService.js';
    initDatabase();
    const status = (fn) => { try { fn(); return 200; } catch (e) { return e.status || 500; } };
    console.log(JSON.stringify({
      loanTerm: status(() => createLoan({ name: 'L', principal_cents: 100000, term_months: 100000 })),
      interval: status(() => createRecurring({ name: 'R', amount: -1000, periodicity: 'MONTHLY', interval_count: 100000000, next_due_date: '2026-02-01' })),
      personEmpty: status(() => createPerson({})),
      personNull: status(() => createPerson(null)),
      categoryColor: status(() => createCategory({ name: 'X', color: 'vermelho' })),
      categoryIcon: status(() => createCategory({ name: 'Y', icon: '<script>' })),
      goalAccount: status(() => createGoal({ name: 'G', target_cents: 10000, account_id: 99999 })),
      goalNotes: status(() => createGoal({ name: 'G2', target_cents: 10000, notes: { a: 1 } })),
      searchObject: status(() => listTransactions({ search: { a: 1 } })),
      excludedString: status(() => bulkDeleteTransactions({ all_filtered: true, expected_count: 0, excluded_ids: '1,2' })),
      profileFormat: status(() => saveImportProfile({ name: 'P', format: '<b>x</b>', mapping: {} })),
      profileMapping: status(() => saveImportProfile({ name: 'P2', format: 'delimited', mapping: { evil: 'x' } })),
      quarantineOverride: status(() => resolveQuarantineItem(1, 'IMPORT', { type: 'HACK' }))
    }));
  `);
  for (const [key, value] of Object.entries(result)) {
    assert.equal(value, 400, `${key} devia ser 400, foi ${value}`);
  }
});

test('P3 applyRules só preenche vazios e é desfazível; âncora de recorrentes', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import { createTransaction } from './src/services/transactionService.js';
    import { createRule, applyRulesToUncategorized } from './src/services/ruleService.js';
    import { undoAuditEntry } from './src/services/auditService.js';
    import { expandOccurrences } from './src/services/planningService.js';
    const db = initDatabase();
    const acc = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('Banco', 'BANK')").run().lastInsertRowid);
    const catA = Number(db.prepare("INSERT INTO categories (name, type) VALUES ('Manual', 'EXPENSE')").run().lastInsertRowid);
    const catB = Number(db.prepare("INSERT INTO categories (name, type) VALUES ('Regra', 'EXPENSE')").run().lastInsertRowid);
    const manual = createTransaction({ account_id: acc, category_id: catA, date: '2026-01-10', amount: -3000, description: 'MERCADO X', type: 'EXPENSE' });
    const empty = createTransaction({ account_id: acc, date: '2026-01-11', amount: -2000, description: 'MERCADO Y', type: 'EXPENSE' });
    createRule({ keyword: 'MERCADO', category_id: catB, auto_type: 'INCOME' });
    const applied = applyRulesToUncategorized();
    const manualAfter = db.prepare('SELECT category_id, type FROM transactions WHERE id = ?').get(manual.id);
    const emptyAfter = db.prepare('SELECT category_id, type FROM transactions WHERE id = ?').get(empty.id);
    if (applied.batch_id) undoAuditEntry(applied.batch_id);
    const emptyUndone = db.prepare('SELECT category_id FROM transactions WHERE id = ?').get(empty.id);
    const occurrences = expandOccurrences(
      { next_due_date: '2026-01-31', periodicity: 'MONTHLY', interval_count: 1, amount: -1000 },
      '2026-01-01', '2026-04-30').map((o) => o.date || o.due_date);
    console.log(JSON.stringify({
      manualCategory: manualAfter.category_id, catA,
      emptyCategory: emptyAfter.category_id, catB, emptyType: emptyAfter.type,
      undoneCategory: emptyUndone.category_id, occurrences
    }));
  `);
  assert.equal(result.manualCategory, result.catA);
  assert.equal(result.emptyCategory, result.catB);
  assert.equal(result.emptyType, 'EXPENSE');
  assert.equal(result.undoneCategory, null);
  assert.deepEqual(result.occurrences, ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
});

test('P3 generateBill/confirmReconcile validam estado, valor e reutilização', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import { createTransaction } from './src/services/transactionService.js';
    import { createRecurring, generateBillFromRecurring, confirmReconcile, updateRecurring } from './src/services/planningService.js';
    const db = initDatabase();
    const acc = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('Banco', 'BANK')").run().lastInsertRowid);
    const status = (fn) => { try { fn(); return 200; } catch (e) { return e.status || 500; } };
    const recurring = createRecurring({ name: 'Renda', amount: -50000, periodicity: 'MONTHLY', next_due_date: '2026-02-01', account_id: acc });
    const bill = generateBillFromRecurring(recurring.id);
    const duplicate = status(() => generateBillFromRecurring(recurring.id));
    const wrongAmount = createTransaction({ account_id: acc, date: '2026-02-01', amount: -1000, description: 'Outro', type: 'EXPENSE' });
    const mismatch = status(() => confirmReconcile({ kind: 'bill', id: bill.id, transaction_id: wrongAmount.id }));
    const right = createTransaction({ account_id: acc, date: '2026-02-01', amount: -50000, description: 'Renda', type: 'EXPENSE' });
    const ok = status(() => confirmReconcile({ kind: 'bill', id: bill.id, transaction_id: right.id }));
    const reuse = status(() => confirmReconcile({ kind: 'recurring', id: recurring.id, transaction_id: right.id }));
    updateRecurring(recurring.id, { is_active: false });
    const inactive = status(() => generateBillFromRecurring(recurring.id));
    console.log(JSON.stringify({ duplicate, mismatch, ok, reuse, inactive }));
  `);
  assert.equal(result.duplicate, 409);
  assert.equal(result.mismatch, 400);
  assert.equal(result.ok, 200);
  assert.equal(result.reuse, 409);
  assert.equal(result.inactive, 400);
});

test('P1-3 gate de escrita bloqueia escritas durante restauro (503)', () => {
  const result = runScenario(`
    import { initDatabase, setDatabaseWriteGate } from './src/db/database.js';
    import { createTransaction } from './src/services/transactionService.js';
    const db = initDatabase();
    const acc = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('Banco', 'BANK')").run().lastInsertRowid);
    setDatabaseWriteGate(true);
    let status = null; let code = null;
    try {
      createTransaction({ account_id: acc, date: '2026-01-10', amount: -1000, description: 'Durante restauro', type: 'EXPENSE' });
    } catch (e) { status = e.status; code = e.code; }
    setDatabaseWriteGate(false);
    const after = createTransaction({ account_id: acc, date: '2026-01-10', amount: -1000, description: 'Depois', type: 'EXPENSE' });
    console.log(JSON.stringify({ status, code, afterId: after.id }));
  `);
  assert.equal(result.status, 503);
  assert.equal(result.code, 'RESTORE_IN_PROGRESS');
  assert.ok(result.afterId > 0);
});

test('P2-12 delete_keys apaga chaves previous e rollback/staging em claro', () => {
  const result = runScenario(`
    import fs from 'node:fs';
    import path from 'node:path';
    import { initDatabase, resolveDatabasePath } from './src/db/database.js';
    import { deleteDatabase } from './src/services/databaseDeletionService.js';
    initDatabase();
    const { createConsistentBackupBuffer, encryptCurrentBackup } = await import('./src/services/backupService.js');
    encryptCurrentBackup(createConsistentBackupBuffer(), 'passphrase-teste');
    const dbPath = resolveDatabasePath();
    const dir = path.dirname(dbPath);
    const leftovers = [
      path.join(dir, 'backup.key'),
      path.join(dir, 'backup.key.previous-2026-01-01'),
      dbPath + '.pre-restore-rollback',
      dbPath + '.restore-tmp-abc',
      dbPath + '.vault.corrupt-123'
    ];
    for (const file of leftovers.slice(1)) fs.writeFileSync(file, 'segredo');
    deleteDatabase({ confirm: 'APAGAR', delete_keys: true, passphrase: 'passphrase-teste' });
    console.log(JSON.stringify({ remaining: leftovers.filter((f) => fs.existsSync(f)) }));
  `);
  assert.deepEqual(result.remaining, []);
});
