// Relatórios mensal/anual + export CSV, resumo tipo IRS (genérico, não
// fiscal oficial) e simuladores (juros compostos, poupança, subscrições).
import { getDatabase } from '../db/database.js';
import { createHttpError } from '../utils/validation.js';
import { csvTextCell } from '../utils/importSecurity.js';

function periodFilter(year, month = null) {
  const y = Number(year);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) throw createHttpError(400, 'Ano inválido.');
  if (month === null || month === undefined) {
    return { from: `${y}-01-01`, to: `${y}-12-31`, label: String(y) };
  }
  const m = Number(month);
  if (!Number.isInteger(m) || m < 1 || m > 12) throw createHttpError(400, 'Mês inválido.');
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    from: `${y}-${String(m).padStart(2, '0')}-01`,
    to: `${y}-${String(m).padStart(2, '0')}-${lastDay}`,
    label: `${y}-${String(m).padStart(2, '0')}`
  };
}

export function periodReport(year, month = null) {
  const db = getDatabase();
  const { from, to, label } = periodFilter(year, month);
  const totals = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN type='INCOME' THEN amount ELSE 0 END),0) AS income_cents,
      COALESCE(SUM(CASE WHEN type='EXPENSE' THEN -amount ELSE 0 END),0) AS expenses_cents,
      COALESCE(SUM(CASE WHEN type='REFUND' THEN amount ELSE 0 END),0) AS refunds_cents,
      COALESCE(SUM(CASE WHEN type='TRANSFER' THEN amount ELSE 0 END),0) AS transfers_cents,
      COUNT(*) AS transactions_count
    FROM transactions WHERE date BETWEEN ? AND ?`).get(from, to);
  const net = totals.income_cents + totals.refunds_cents - totals.expenses_cents;
  const byCategory = db.prepare(`
    SELECT COALESCE(c.name,'Sem categoria') AS category, t.type,
      COUNT(*) AS count, SUM(t.amount) AS total_cents
    FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
    WHERE t.date BETWEEN ? AND ?
    GROUP BY category, t.type ORDER BY ABS(total_cents) DESC`).all(from, to);
  const byAccount = db.prepare(`
    SELECT a.name AS account, COUNT(*) AS count, SUM(t.amount) AS total_cents
    FROM transactions t JOIN accounts a ON a.id = t.account_id
    WHERE t.date BETWEEN ? AND ? GROUP BY a.name ORDER BY ABS(total_cents) DESC`).all(from, to);
  const topExpenses = db.prepare(`
    SELECT description, COUNT(*) AS count, SUM(-amount) AS total_cents
    FROM transactions WHERE date BETWEEN ? AND ? AND type='EXPENSE'
    GROUP BY description ORDER BY total_cents DESC LIMIT 10`).all(from, to);
  const monthly = month ? [] : db.prepare(`
    SELECT substr(date,1,7) AS month,
      COALESCE(SUM(CASE WHEN type='INCOME' THEN amount ELSE 0 END),0) AS income_cents,
      COALESCE(SUM(CASE WHEN type='EXPENSE' THEN -amount ELSE 0 END),0) AS expenses_cents
    FROM transactions WHERE date BETWEEN ? AND ? GROUP BY month ORDER BY month`).all(from, to);
  return {
    period: label, from, to, ...totals,
    net_cents: net,
    savings_rate_percent: totals.income_cents > 0
      ? Math.round((net / totals.income_cents) * 1000) / 10 : 0,
    by_category: byCategory, by_account: byAccount,
    top_expenses: topExpenses, monthly
  };
}

export function reportCsv(year, month = null) {
  const report = periodReport(year, month);
  const eur = (cents) => (cents / 100).toFixed(2).replace('.', ',');
  const lines = [
    `Relatório;${report.period}`,
    `Receitas;${eur(report.income_cents)}`,
    `Despesas;${eur(report.expenses_cents)}`,
    `Reembolsos;${eur(report.refunds_cents)}`,
    `Saldo do período;${eur(report.net_cents)}`,
    `Taxa de poupança (%);${String(report.savings_rate_percent).replace('.', ',')}`,
    '',
    'Categoria;Tipo;Movimentos;Total (€)',
    ...report.by_category.map((row) =>
      `${csvTextCell(row.category)};${row.type};${row.count};${eur(row.total_cents)}`),
    '',
    'Conta;Movimentos;Total (€)',
    ...report.by_account.map((row) =>
      `${csvTextCell(row.account)};${row.count};${eur(row.total_cents)}`)
  ];
  return lines.join('\n');
}

export function irsSummary(year) {
  const db = getDatabase();
  const { from, to } = periodFilter(year);
  const report = periodReport(year);
  const tableExists = (name) => Boolean(
    db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name));
  const dividends = tableExists('investment_dividends')
    ? db.prepare('SELECT COALESCE(SUM(amount_cents),0) AS total FROM investment_dividends WHERE date BETWEEN ? AND ?')
      .get(from, to).total : 0;
  return {
    year: Number(year),
    disclaimer: 'Resumo genérico de apoio, não é documento fiscal oficial nem substitui a declaração de IRS.',
    income_by_category: report.by_category.filter((r) => r.type === 'INCOME'),
    expenses_by_category: report.by_category.filter((r) => r.type === 'EXPENSE'),
    income_cents: report.income_cents,
    expenses_cents: report.expenses_cents,
    dividends_cents: dividends,
    net_cents: report.net_cents
  };
}

export function compoundInterest({ initial_cents = 0, monthly_cents = 0, annual_rate_percent = 0, years = 1 } = {}) {
  const initial = Number(initial_cents); const monthly = Number(monthly_cents);
  const rate = Number(annual_rate_percent); const termYears = Number(years);
  if (![initial, monthly, rate, termYears].every(Number.isFinite) || termYears <= 0 || termYears > 60) {
    throw createHttpError(400, 'Parâmetros de simulação inválidos.');
  }
  const monthlyRate = rate / 100 / 12;
  const months = Math.round(termYears * 12);
  let balance = initial;
  const yearly = [];
  for (let month = 1; month <= months; month += 1) {
    balance = balance * (1 + monthlyRate) + monthly;
    if (month % 12 === 0 || month === months) {
      yearly.push({ year: Math.ceil(month / 12), balance_cents: Math.round(balance) });
    }
  }
  const contributed = initial + monthly * months;
  return {
    final_cents: Math.round(balance),
    contributed_cents: Math.round(contributed),
    interest_cents: Math.round(balance - contributed),
    months, yearly
  };
}

export function subscriptionsAnnualCost() {
  const db = getDatabase();
  const rows = db.prepare('SELECT * FROM recurring_payments WHERE is_active = 1').all();
  const factor = { WEEKLY: 52, MONTHLY: 12, QUARTERLY: 4, YEARLY: 1 };
  const items = rows.map((row) => ({
    name: row.name,
    amount_cents: row.amount,
    periodicity: row.periodicity,
    annual_cents: Math.round(Math.abs(row.amount) * (factor[row.periodicity] || 12) / (row.interval_count || 1))
  })).sort((a, b) => b.annual_cents - a.annual_cents);
  return { items, total_annual_cents: items.reduce((s, i) => s + i.annual_cents, 0) };
}
