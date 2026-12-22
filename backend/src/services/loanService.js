// Empréstimos/créditos: tabela de amortização (prestação constante),
// custo total, pagamentos registados e saldo em dívida.
import { getDatabase } from '../db/database.js';
import { createHttpError, optionalId, optionalString, requireInteger, requireIntegerInRange, requireNonEmptyString, requirePlainObject, requirePositiveInteger, requireValidDate } from '../utils/validation.js';

export const MAX_TERM_MONTHS = 600; // 50 anos

export function amortizationSchedule(loan) {
  const monthlyRate = loan.annual_rate_bps / 10000 / 12;
  // Teto defensivo também na leitura: BD antiga/manual com prazo gigante
  // não pode gerar uma tabela sem fim.
  const n = Math.min(Math.max(1, loan.term_months || 1), MAX_TERM_MONTHS);
  const payment = monthlyRate === 0
    ? Math.round(loan.principal_cents / n)
    : Math.round((loan.principal_cents * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -n)));
  const rows = [];
  let balance = loan.principal_cents;
  const start = new Date(`${loan.start_date}T00:00:00Z`);
  for (let month = 1; month <= n; month += 1) {
    const interest = Math.round(balance * monthlyRate);
    let principal = payment - interest;
    let actualPayment = payment;
    if (month === n || principal > balance) {
      principal = balance;
      actualPayment = principal + interest;
    }
    balance -= principal;
    // Âncora no dia de início com clamp ao fim do mês (31 jan -> 28 fev -> 31 mar).
    const totalMonths = start.getUTCFullYear() * 12 + start.getUTCMonth() + month;
    const year = Math.floor(totalMonths / 12);
    const monthIndex = totalMonths % 12;
    const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
    const day = Math.min(start.getUTCDate(), lastDay);
    const date = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    rows.push({
      month, date,
      payment_cents: actualPayment, interest_cents: interest,
      principal_cents: principal, balance_cents: balance
    });
    if (balance <= 0) break;
  }
  return {
    monthly_payment_cents: payment,
    total_payment_cents: rows.reduce((s, r) => s + r.payment_cents, 0),
    total_interest_cents: rows.reduce((s, r) => s + r.interest_cents, 0),
    rows
  };
}

function enrich(loan, payments) {
  const schedule = amortizationSchedule(loan);
  const paidPrincipal = payments.reduce((s, p) => s + p.principal_cents, 0);
  const paidTotal = payments.reduce((s, p) => s + p.amount_cents, 0);
  return {
    ...loan,
    annual_rate_percent: loan.annual_rate_bps / 100,
    monthly_payment_cents: schedule.monthly_payment_cents,
    total_cost_cents: schedule.total_payment_cents,
    total_interest_cents: schedule.total_interest_cents,
    outstanding_cents: Math.max(0, loan.principal_cents - paidPrincipal),
    paid_cents: paidTotal,
    payments_count: payments.length,
    schedule: schedule.rows,
    payments
  };
}

export function listLoans() {
  const db = getDatabase();
  const loans = db.prepare('SELECT * FROM loans ORDER BY is_active DESC, start_date DESC').all();
  return loans.map((loan) => enrich(loan,
    db.prepare('SELECT * FROM loan_payments WHERE loan_id = ? ORDER BY date, id').all(loan.id)));
}

function validateLoan(payload, existing = {}) {
  requirePlainObject(payload);
  const rateBps = payload.annual_rate_bps !== undefined
    ? requireInteger(payload.annual_rate_bps, 'annual_rate_bps')
    : payload.annual_rate_percent !== undefined
      ? Math.round(Number(payload.annual_rate_percent) * 100)
      : existing.annual_rate_bps ?? 0;
  if (!Number.isFinite(rateBps) || rateBps < 0 || rateBps > 10000) {
    throw createHttpError(400, 'A taxa anual deve estar entre 0% e 100%.');
  }
  return {
    name: payload.name !== undefined ? requireNonEmptyString(payload.name, 'name') : existing.name,
    principal_cents: payload.principal_cents !== undefined
      ? requirePositiveInteger(payload.principal_cents, 'principal_cents') : existing.principal_cents,
    annual_rate_bps: rateBps,
    term_months: payload.term_months !== undefined
      ? requireIntegerInRange(payload.term_months, 'term_months', 1, MAX_TERM_MONTHS) : existing.term_months,
    start_date: payload.start_date !== undefined
      ? requireValidDate(payload.start_date, 'start_date') : existing.start_date,
    account_id: payload.account_id !== undefined ? optionalId(payload.account_id, 'account_id') : existing.account_id ?? null,
    notes: payload.notes !== undefined ? optionalString(payload.notes, 'notes') : existing.notes ?? null,
    is_active: payload.is_active !== undefined ? (payload.is_active ? 1 : 0) : existing.is_active ?? 1
  };
}

export function createLoan(payload) {
  const data = validateLoan(payload);
  if (!data.name || !data.principal_cents || !data.term_months || !data.start_date) {
    throw createHttpError(400, 'name, principal_cents, term_months e start_date são obrigatórios.');
  }
  const db = getDatabase();
  if (data.account_id && !db.prepare('SELECT id FROM accounts WHERE id = ?').get(data.account_id)) throw createHttpError(400, 'A conta indicada não existe.');
  const result = db.prepare(`INSERT INTO loans
      (name, principal_cents, annual_rate_bps, term_months, start_date, account_id, notes, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(data.name, data.principal_cents, data.annual_rate_bps, data.term_months,
      data.start_date, data.account_id, data.notes, data.is_active);
  return listLoans().find((l) => l.id === Number(result.lastInsertRowid));
}

export function updateLoan(id, payload) {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM loans WHERE id = ?').get(id);
  if (!existing) throw createHttpError(404, 'Empréstimo não encontrado.');
  const data = validateLoan(payload, existing);
  if (data.account_id && !db.prepare('SELECT id FROM accounts WHERE id = ?').get(data.account_id)) throw createHttpError(400, 'A conta indicada não existe.');
  db.prepare(`UPDATE loans SET name=?, principal_cents=?, annual_rate_bps=?, term_months=?,
      start_date=?, account_id=?, notes=?, is_active=? WHERE id=?`)
    .run(data.name, data.principal_cents, data.annual_rate_bps, data.term_months,
      data.start_date, data.account_id, data.notes, data.is_active, id);
  return listLoans().find((l) => l.id === id);
}

export function deleteLoan(id) {
  const result = getDatabase().prepare('DELETE FROM loans WHERE id = ?').run(id);
  if (result.changes === 0) throw createHttpError(404, 'Empréstimo não encontrado.');
  return { deleted: true };
}

export function addPayment(loanId, payload) {
  requirePlainObject(payload);
  const db = getDatabase();
  const loan = db.prepare('SELECT * FROM loans WHERE id = ?').get(loanId);
  if (!loan) throw createHttpError(404, 'Empréstimo não encontrado.');
  const amount = requirePositiveInteger(payload.amount_cents, 'amount_cents');
  const date = requireValidDate(payload.date || new Date().toISOString().slice(0, 10), 'date');
  // Sem repartição indicada, usa a próxima linha da tabela de amortização.
  const paymentsCount = db.prepare('SELECT COUNT(*) AS n FROM loan_payments WHERE loan_id = ?').get(loanId).n;
  const nextRow = amortizationSchedule(loan).rows[paymentsCount];
  const interest = payload.interest_cents !== undefined
    ? requireInteger(payload.interest_cents, 'interest_cents')
    : Math.min(amount, nextRow?.interest_cents ?? 0);
  const principal = payload.principal_cents !== undefined
    ? requireInteger(payload.principal_cents, 'principal_cents')
    : Math.max(0, amount - interest);
  if (interest < 0 || principal < 0 || interest + principal > amount) {
    throw createHttpError(400, 'A repartição capital/juros não pode exceder o valor do pagamento.');
  }
  const transactionId = optionalId(payload.transaction_id, 'transaction_id');
  if (transactionId && !db.prepare('SELECT id FROM transactions WHERE id = ?').get(transactionId)) {
    throw createHttpError(404, 'Movimento não encontrado.');
  }
  const result = db.prepare(`INSERT INTO loan_payments
      (loan_id, date, amount_cents, principal_cents, interest_cents, transaction_id, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(loanId, date, amount, principal, interest, transactionId, optionalString(payload.notes, 'notes'));
  return db.prepare('SELECT * FROM loan_payments WHERE id = ?').get(result.lastInsertRowid);
}
