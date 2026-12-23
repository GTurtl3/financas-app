// Imports
import { getDatabase } from '../db/database.js';

// Saldo atual: com saldo de extrato, é esse saldo mais os movimentos
// posteriores à data do extrato (os anteriores já estão nele; somá-los
// outra vez duplicava). Sem data do extrato (legado), fica o saldo do
// extrato. A diferença/reconciliação compara só até à data do extrato.
const BALANCE_SELECT = `
      a.*,
      (a.initial_balance + COALESCE(SUM(t.amount), 0)) AS computed_balance,
      CASE
        WHEN a.statement_balance IS NULL
          THEN a.initial_balance + COALESCE(SUM(t.amount), 0)
        WHEN a.statement_balance_date IS NULL THEN a.statement_balance + COALESCE(SUM(
          CASE WHEN a.statement_balance_max_tx_id IS NOT NULL
            AND t.id > a.statement_balance_max_tx_id THEN t.amount ELSE 0 END), 0)
        ELSE a.statement_balance + COALESCE(SUM(
          CASE WHEN t.date > a.statement_balance_date
            OR (a.statement_balance_max_tx_id IS NOT NULL
              AND t.id > a.statement_balance_max_tx_id) THEN t.amount ELSE 0 END), 0)
      END AS current_balance,
      CASE WHEN a.statement_balance IS NULL THEN NULL
        ELSE (a.initial_balance + COALESCE(SUM(
          CASE WHEN a.statement_balance_date IS NULL OR t.date <= a.statement_balance_date
            THEN t.amount ELSE 0 END), 0)) - a.statement_balance END AS balance_difference,
      CASE WHEN a.statement_balance IS NOT NULL
        AND (a.initial_balance + COALESCE(SUM(
          CASE WHEN a.statement_balance_date IS NULL OR t.date <= a.statement_balance_date
            THEN t.amount ELSE 0 END), 0)) = a.statement_balance THEN 1 ELSE 0 END AS is_reconciled`;

// Main Logic
export function findAllWithBalance() {
  const db = getDatabase();
  return db.prepare(`
    SELECT ${BALANCE_SELECT}
    FROM accounts a
    LEFT JOIN transactions t ON t.account_id = a.id
    GROUP BY a.id
    ORDER BY a.id ASC
  `).all();
}

export function findByIdWithBalance(id) {
  const db = getDatabase();
  return db.prepare(`
    SELECT ${BALANCE_SELECT}
    FROM accounts a
    LEFT JOIN transactions t ON t.account_id = a.id
    WHERE a.id = ?
    GROUP BY a.id
  `).get(id);
}

export function findById(id) {
  const db = getDatabase();
  return db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
}

export function create({ name, type, parser_type, initial_balance, currency = 'EUR' }) {
  const db = getDatabase();
  const result = db.prepare(`
    INSERT INTO accounts (name, type, parser_type, initial_balance, currency)
    VALUES (?, ?, ?, ?, ?)
  `).run(name, type, parser_type, initial_balance, currency);

  return findByIdWithBalance(result.lastInsertRowid);
}

export function update(id, { name, type, parser_type, initial_balance, is_active, currency = 'EUR' }) {
  const db = getDatabase();
  db.prepare(`
    UPDATE accounts
    SET name = ?, type = ?, parser_type = ?, initial_balance = ?, is_active = ?, currency = ?
    WHERE id = ?
  `).run(name, type, parser_type, initial_balance, is_active, currency, id);

  return findByIdWithBalance(id);
}

export function countTransactions(accountId) {
  const db = getDatabase();
  const row = db.prepare('SELECT COUNT(*) AS total FROM transactions WHERE account_id = ?').get(accountId);
  return row.total;
}

export function remove(id) {
  const db = getDatabase();
  return db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
}

export function findActiveCashAccount() {
  const db = getDatabase();
  return db.prepare(`
    SELECT * FROM accounts
    WHERE type = 'CASH' AND is_active = 1
    ORDER BY id ASC
    LIMIT 1
  `).get();
}
export function recordStatementBalance(id, balance, date) {
  // Histórico completo em checkpoints; o espelho em accounts só avança
  // (extrato antigo reimportado não substitui o saldo mais recente).
  return createCheckpoint(id, {
    balance_cents: balance, checkpoint_date: date, source: 'statement'
  });
}

// --- Checkpoints de saldo (histórico de saldos de extrato) ---
// Um movimento está incluído num checkpoint quando a data não passa a do
// checkpoint e o id não passa o maior id registado (retroativos criados
// depois ficam fora, como no cálculo de saldo atual).
function includedInCheckpoint(tx, checkpoint) {
  if (checkpoint.checkpoint_date && tx.date > checkpoint.checkpoint_date) return false;
  if (checkpoint.max_tx_id !== null && checkpoint.max_tx_id !== undefined
    && tx.id > checkpoint.max_tx_id) return false;
  return true;
}

export function listCheckpoints(accountId) {
  const db = getDatabase();
  const account = findById(accountId);
  if (!account) return null;
  const checkpoints = db.prepare(`SELECT * FROM account_balance_checkpoints
    WHERE account_id = ?
    ORDER BY COALESCE(checkpoint_date, '9999-12-31') ASC, id ASC`).all(accountId);
  const txs = db.prepare(
    'SELECT id, date, amount FROM transactions WHERE account_id = ?').all(accountId);
  // Divergência do intervalo: saldo do checkpoint menos o esperado
  // (checkpoint anterior + movimentos incluídos entre os dois; no
  // primeiro, saldo inicial + movimentos incluídos até ele). Em cêntimos.
  let previous = null;
  let previousIncluded = 0;
  return checkpoints.map((checkpoint) => {
    const included = txs.reduce(
      (sum, tx) => sum + (includedInCheckpoint(tx, checkpoint) ? tx.amount : 0), 0);
    const expected = previous === null
      ? account.initial_balance + included
      : previous.balance_cents + (included - previousIncluded);
    const row = {
      ...checkpoint,
      interval_from_checkpoint_id: previous?.id ?? null,
      interval_from_date: previous?.checkpoint_date ?? null,
      expected_balance_cents: expected,
      divergence_cents: checkpoint.balance_cents - expected,
      is_reconciled: checkpoint.balance_cents === expected ? 1 : 0
    };
    previous = checkpoint;
    previousIncluded = included;
    return row;
  });
}

export function createCheckpoint(accountId, { balance_cents, checkpoint_date = null, max_tx_id = null, source = 'manual' }) {
  const db = getDatabase();
  return db.transaction(() => {
    const resolvedMaxTxId = max_tx_id ?? db.prepare(
      'SELECT COALESCE(MAX(id), 0) AS max_id FROM transactions WHERE account_id = ?'
    ).get(accountId).max_id;
    db.prepare(`INSERT OR IGNORE INTO account_balance_checkpoints
        (account_id, balance_cents, checkpoint_date, max_tx_id, source)
      VALUES (?, ?, ?, ?, ?)`)
      .run(accountId, balance_cents, checkpoint_date, resolvedMaxTxId, source);
    const checkpoint = db.prepare(`SELECT * FROM account_balance_checkpoints
      WHERE account_id = ? AND balance_cents = ?
        AND COALESCE(checkpoint_date, '') = COALESCE(?, '')
        AND COALESCE(max_tx_id, -1) = COALESCE(?, -1)`)
      .get(accountId, balance_cents, checkpoint_date, resolvedMaxTxId);
    // Espelho accounts.statement_* só avança (checkpoint antigo não regride).
    db.prepare(`UPDATE accounts SET statement_balance = ?, statement_balance_date = ?,
        statement_balance_max_tx_id = ?
      WHERE id = ? AND (statement_balance_date IS NULL
        OR COALESCE(?, '9999-12-31') >= statement_balance_date)`)
      .run(balance_cents, checkpoint_date, resolvedMaxTxId, accountId, checkpoint_date);
    return listCheckpoints(accountId).find((row) => row.id === checkpoint.id);
  })();
}
