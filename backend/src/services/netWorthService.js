// Património líquido = contas + bens + investimentos − passivos − dívidas.
// Investimentos entram quando a tabela de posições existir (módulo seguinte);
// até lá valem 0 sem partir BDs antigas.
import { getDatabase } from '../db/database.js';
import { createHttpError, optionalString, requireEnum, requireInteger, requireNonEmptyString, requirePlainObject, requireValidDate } from '../utils/validation.js';
import { BASE_CURRENCY, multiCurrencyWarning, totalsByCurrency } from '../utils/currency.js';

const KINDS = ['ASSET', 'LIABILITY'];

function tableExists(db, name) {
  return Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name));
}

export function investmentsByCurrency(db = getDatabase()) {
  if (!tableExists(db, 'investment_positions')) return {};
  const rows = db.prepare(`
    SELECT COALESCE(currency, 'EUR') AS currency,
      COALESCE(SUM(quantity_milli * current_price_cents / 1000), 0) AS total
    FROM investment_positions WHERE is_active = 1 GROUP BY currency`).all();
  return totalsByCurrency(rows.map((r) => ({ currency: r.currency, amount_cents: Math.round(r.total) })));
}

export function investmentsValueCents(db = getDatabase()) {
  return investmentsByCurrency(db)[BASE_CURRENCY] || 0;
}

export function loansOutstandingCents(db = getDatabase()) {
  if (!tableExists(db, 'loans')) return 0;
  const loans = db.prepare('SELECT * FROM loans WHERE is_active = 1').all();
  let total = 0;
  for (const loan of loans) {
    const paid = db.prepare(
      'SELECT COALESCE(SUM(principal_cents),0) AS p FROM loan_payments WHERE loan_id = ?'
    ).get(loan.id).p;
    total += Math.max(0, loan.principal_cents - paid);
  }
  return total;
}

export function getSummary() {
  const db = getDatabase();
  const accountRows = db.prepare(`
    SELECT a.currency, CASE
        WHEN a.statement_balance IS NULL THEN a.initial_balance + COALESCE(tx.total, 0)
        WHEN a.statement_balance_date IS NULL THEN a.statement_balance + COALESCE(tx.after_record_total, 0)
        ELSE a.statement_balance + COALESCE(tx.after_total, 0) END AS balance
    FROM accounts a
    LEFT JOIN (SELECT t.account_id, SUM(t.amount) AS total,
        SUM(CASE WHEN t.date > a2.statement_balance_date
          OR (a2.statement_balance_max_tx_id IS NOT NULL AND t.id > a2.statement_balance_max_tx_id)
          THEN t.amount ELSE 0 END) AS after_total,
        SUM(CASE WHEN a2.statement_balance_max_tx_id IS NOT NULL
          AND t.id > a2.statement_balance_max_tx_id THEN t.amount ELSE 0 END) AS after_record_total
      FROM transactions t JOIN accounts a2 ON a2.id = t.account_id
      GROUP BY t.account_id) tx
      ON tx.account_id = a.id
    WHERE a.is_active = 1`).all();
  const accountsByCurrency = totalsByCurrency(
    accountRows.map((r) => ({ currency: r.currency, amount_cents: r.balance }))
  );
  const accounts = accountsByCurrency[BASE_CURRENCY] || 0;
  const items = db.prepare('SELECT * FROM net_worth_items WHERE is_active = 1 ORDER BY kind, name').all();
  const assets = items.filter((i) => i.kind === 'ASSET').reduce((sum, i) => sum + i.value_cents, 0);
  const liabilities = items.filter((i) => i.kind === 'LIABILITY').reduce((sum, i) => sum + i.value_cents, 0);
  // Dívidas nos dois sentidos: o que devo subtrai, o que me devem
  // (OWED_TO_ME, líquido de acertos) é um ativo e soma.
  const debtRows = db.prepare(`
    SELECT d.direction, COALESCE(SUM(d.amount - COALESCE(s.paid,0)),0) AS total
    FROM debts d
    LEFT JOIN (SELECT debt_id, SUM(amount) AS paid FROM debt_settlements WHERE debt_id IS NOT NULL GROUP BY debt_id) s
      ON s.debt_id = d.id
    WHERE d.status != 'SETTLED'
    GROUP BY d.direction`).all();
  const owedByDirection = Object.fromEntries(debtRows.map((r) => [r.direction, Math.max(0, r.total)]));
  const owedToMe = owedByDirection.OWED_TO_ME || 0;
  const debts = (owedByDirection.I_OWE || 0) + loansOutstandingCents(db);
  const investmentsByCur = investmentsByCurrency(db);
  const investments = investmentsByCur[BASE_CURRENCY] || 0;
  const warning = multiCurrencyWarning({ ...accountsByCurrency, ...investmentsByCur });
  return {
    accounts_cents: accounts,
    accounts_by_currency: accountsByCurrency,
    assets_cents: assets,
    investments_cents: investments,
    investments_by_currency: investmentsByCur,
    liabilities_cents: liabilities,
    debts_cents: debts,
    owed_to_me_cents: owedToMe,
    total_cents: accounts + assets + investments + owedToMe - liabilities - debts,
    currency: BASE_CURRENCY,
    multi_currency_warning: warning,
    items
  };
}

export function listItems() {
  return getDatabase().prepare('SELECT * FROM net_worth_items ORDER BY kind, name').all();
}

function validateItem(payload, existing = {}) {
  requirePlainObject(payload);
  const value = payload.value_cents !== undefined ? requireInteger(payload.value_cents, 'value_cents') : existing.value_cents ?? 0;
  if (value < 0) throw createHttpError(400, 'value_cents não pode ser negativo.');
  return {
    name: payload.name !== undefined ? requireNonEmptyString(payload.name, 'name') : existing.name,
    kind: payload.kind !== undefined ? requireEnum(payload.kind, KINDS, 'kind') : existing.kind,
    category: payload.category !== undefined ? requireNonEmptyString(payload.category, 'category') : existing.category || 'OTHER',
    value_cents: value,
    notes: payload.notes !== undefined ? optionalString(payload.notes, 'notes') : existing.notes ?? null,
    is_active: payload.is_active !== undefined ? (payload.is_active ? 1 : 0) : existing.is_active ?? 1
  };
}

export function createItem(payload) {
  const data = validateItem(payload);
  if (!data.name || !data.kind) throw createHttpError(400, 'name e kind são obrigatórios.');
  const db = getDatabase();
  const result = db.prepare(`INSERT INTO net_worth_items (name, kind, category, value_cents, notes, is_active)
    VALUES (?, ?, ?, ?, ?, ?)`).run(data.name, data.kind, data.category, data.value_cents, data.notes, data.is_active);
  return db.prepare('SELECT * FROM net_worth_items WHERE id = ?').get(result.lastInsertRowid);
}

export function updateItem(id, payload) {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM net_worth_items WHERE id = ?').get(id);
  if (!existing) throw createHttpError(404, 'Item de património não encontrado.');
  const data = validateItem(payload, existing);
  db.prepare(`UPDATE net_worth_items SET name=?, kind=?, category=?, value_cents=?, notes=?, is_active=?,
    updated_at=datetime('now') WHERE id=?`)
    .run(data.name, data.kind, data.category, data.value_cents, data.notes, data.is_active, id);
  return db.prepare('SELECT * FROM net_worth_items WHERE id = ?').get(id);
}

export function deleteItem(id) {
  const result = getDatabase().prepare('DELETE FROM net_worth_items WHERE id = ?').run(id);
  if (result.changes === 0) throw createHttpError(404, 'Item de património não encontrado.');
  return { deleted: true };
}

export function createSnapshot(date = new Date().toISOString().slice(0, 10)) {
  requireValidDate(date, 'date');
  const summary = getSummary();
  const db = getDatabase();
  // Componentes somam o total: owed_to_me entra no snapshot como no resumo.
  db.prepare(`INSERT INTO net_worth_snapshots
      (date, accounts_cents, assets_cents, investments_cents, liabilities_cents, debts_cents, owed_to_me_cents, total_cents)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(date) DO UPDATE SET accounts_cents=excluded.accounts_cents, assets_cents=excluded.assets_cents,
      investments_cents=excluded.investments_cents, liabilities_cents=excluded.liabilities_cents,
      debts_cents=excluded.debts_cents, owed_to_me_cents=excluded.owed_to_me_cents, total_cents=excluded.total_cents`)
    .run(date, summary.accounts_cents, summary.assets_cents, summary.investments_cents,
      summary.liabilities_cents, summary.debts_cents, summary.owed_to_me_cents, summary.total_cents);
  return db.prepare('SELECT * FROM net_worth_snapshots WHERE date = ?').get(date);
}

export function listSnapshots() {
  return getDatabase().prepare('SELECT * FROM net_worth_snapshots ORDER BY date ASC').all();
}
