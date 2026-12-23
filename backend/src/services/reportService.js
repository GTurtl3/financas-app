// Relatórios mensal/anual + export CSV, resumo tipo IRS (genérico, não
// fiscal oficial) e simuladores (juros compostos, poupança, subscrições).
import { getDatabase } from '../db/database.js';
import { createHttpError, requirePlainObject } from '../utils/validation.js';
import { csvTextCell } from '../utils/importSecurity.js';
import { uncategorizedTransferLikeSql } from '../utils/transferLike.js';
import { BASE_CURRENCY, multiCurrencyWarning } from '../utils/currency.js';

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
  // Totais principais só EUR; outras moedas separadas em totals_by_currency.
  const totalsByCurrencyRows = db.prepare(`
    SELECT COALESCE(a.currency, 'EUR') AS currency,
      COALESCE(SUM(CASE WHEN t.type='INCOME' AND NOT ${uncategorizedTransferLikeSql()} THEN t.amount ELSE 0 END),0) AS income_cents,
      COALESCE(SUM(CASE WHEN t.type='EXPENSE' AND NOT ${uncategorizedTransferLikeSql()} THEN -t.amount ELSE 0 END),0) AS expenses_cents,
      COALESCE(SUM(CASE WHEN t.type='REFUND' THEN t.amount ELSE 0 END),0) AS refunds_cents,
      COALESCE(SUM(CASE WHEN t.type='TRANSFER' THEN t.amount ELSE 0 END),0) AS transfers_cents,
      COUNT(*) AS transactions_count
    FROM transactions t JOIN accounts a ON a.id = t.account_id
    WHERE t.date BETWEEN ? AND ? GROUP BY a.currency`).all(from, to);
  const totalsByCurrency = Object.fromEntries(totalsByCurrencyRows.map((row) => {
    const { currency, ...rest } = row;
    return [String(currency).toUpperCase(), {
      ...rest, net_cents: rest.income_cents + rest.refunds_cents - rest.expenses_cents
    }];
  }));
  const totals = totalsByCurrency[BASE_CURRENCY]
    || { income_cents: 0, expenses_cents: 0, refunds_cents: 0, transfers_cents: 0, transactions_count: 0 };
  const net = totals.income_cents + totals.refunds_cents - totals.expenses_cents;
  const byCategory = db.prepare(`
    SELECT COALESCE(c.name,'Sem categoria') AS category, t.type,
      COALESCE(a.currency, 'EUR') AS currency,
      COUNT(*) AS count, SUM(t.amount) AS total_cents
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    WHERE t.date BETWEEN ? AND ?
    GROUP BY category, t.type, a.currency ORDER BY ABS(total_cents) DESC`).all(from, to);
  const byAccount = db.prepare(`
    SELECT a.name AS account, COALESCE(a.currency, 'EUR') AS currency,
      COUNT(*) AS count, SUM(t.amount) AS total_cents
    FROM transactions t JOIN accounts a ON a.id = t.account_id
    WHERE t.date BETWEEN ? AND ? GROUP BY a.name, a.currency ORDER BY ABS(total_cents) DESC`).all(from, to);
  const topExpenses = db.prepare(`
    SELECT t.description, COUNT(*) AS count, SUM(-t.amount) AS total_cents
    FROM transactions t JOIN accounts a ON a.id = t.account_id
    WHERE t.date BETWEEN ? AND ? AND t.type='EXPENSE'
      AND COALESCE(a.currency, 'EUR') = 'EUR'
    GROUP BY t.description ORDER BY total_cents DESC LIMIT 10`).all(from, to);
  const monthly = month ? [] : db.prepare(`
    SELECT substr(t.date,1,7) AS month,
      COALESCE(SUM(CASE WHEN t.type='INCOME' AND NOT ${uncategorizedTransferLikeSql()} THEN t.amount ELSE 0 END),0) AS income_cents,
      COALESCE(SUM(CASE WHEN t.type='EXPENSE' AND NOT ${uncategorizedTransferLikeSql()} THEN -t.amount ELSE 0 END),0) AS expenses_cents
    FROM transactions t JOIN accounts a ON a.id = t.account_id
    WHERE t.date BETWEEN ? AND ? AND COALESCE(a.currency, 'EUR') = 'EUR'
    GROUP BY month ORDER BY month`).all(from, to);
  return {
    period: label, from, to, ...totals,
    currency: BASE_CURRENCY,
    totals_by_currency: totalsByCurrency,
    multi_currency_warning: multiCurrencyWarning(totalsByCurrency),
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
    `Entradas;${eur(report.income_cents)}`,
    `Despesas;${eur(report.expenses_cents)}`,
    `Reembolsos;${eur(report.refunds_cents)}`,
    `Saldo do período;${eur(report.net_cents)}`,
    `Taxa de poupança (%);${String(report.savings_rate_percent).replace('.', ',')}`,
    'Moeda dos totais;EUR (outras moedas à parte, sem conversão)',
    ...Object.entries(report.totals_by_currency)
      .filter(([currency]) => currency !== 'EUR')
      .map(([currency, t]) => `Saldo do período (${currency});${eur(t.net_cents)}`),
    '',
    'Categoria;Tipo;Moeda;Movimentos;Total',
    ...report.by_category.map((row) =>
      `${csvTextCell(row.category)};${row.type};${row.currency};${row.count};${eur(row.total_cents)}`),
    '',
    'Conta;Moeda;Movimentos;Total',
    ...report.by_account.map((row) =>
      `${csvTextCell(row.account)};${row.currency};${row.count};${eur(row.total_cents)}`)
  ];
  return lines.join('\n');
}

export function irsSummary(year) {
  const db = getDatabase();
  const { from, to } = periodFilter(year);
  const report = periodReport(year);
  const tableExists = (name) => Boolean(
    db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name));
  const dividendRows = tableExists('investment_dividends')
    ? db.prepare(`SELECT COALESCE(p.currency, 'EUR') AS currency,
        COALESCE(SUM(d.amount_cents),0) AS total
      FROM investment_dividends d
      JOIN investment_positions p ON p.id = d.position_id
      WHERE d.date BETWEEN ? AND ? GROUP BY p.currency`).all(from, to) : [];
  const dividendsByCurrency = Object.fromEntries(
    dividendRows.map((r) => [String(r.currency).toUpperCase(), r.total]));
  const dividends = dividendsByCurrency[BASE_CURRENCY] || 0;
  return {
    year: Number(year),
    disclaimer: 'Resumo genérico de apoio, não é documento fiscal oficial nem substitui a declaração de IRS.',
    income_by_category: report.by_category.filter((r) => r.type === 'INCOME'),
    expenses_by_category: report.by_category.filter((r) => r.type === 'EXPENSE'),
    income_cents: report.income_cents,
    expenses_cents: report.expenses_cents,
    dividends_cents: dividends,
    dividends_by_currency: dividendsByCurrency,
    currency: BASE_CURRENCY,
    multi_currency_warning: report.multi_currency_warning,
    net_cents: report.net_cents
  };
}

export function compoundInterest(payload = {}) {
  requirePlainObject(payload);
  const { initial_cents = 0, monthly_cents = 0, annual_rate_percent = 0, years = 1 } = payload;
  const initial = Number(initial_cents); const monthly = Number(monthly_cents);
  const rate = Number(annual_rate_percent); const termYears = Number(years);
  if (![initial, monthly, rate, termYears].every(Number.isFinite)
    || termYears <= 0 || termYears > 60
    || Math.abs(initial) > 100000000000 || Math.abs(monthly) > 1000000000
    || rate < -50 || rate > 100) {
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
  const rows = db.prepare(`SELECT r.*, COALESCE(a.currency, 'EUR') AS account_currency
    FROM recurring_payments r LEFT JOIN accounts a ON a.id = r.account_id
    WHERE r.is_active = 1`).all();
  const factor = { WEEKLY: 52, MONTHLY: 12, QUARTERLY: 4, YEARLY: 1 };
  const items = rows.map((row) => ({
    name: row.name,
    amount_cents: row.amount,
    currency: String(row.account_currency).toUpperCase(),
    periodicity: row.periodicity,
    annual_cents: Math.round(Math.abs(row.amount) * (factor[row.periodicity] || 12)
      / Math.min(Math.max(1, row.interval_count || 1), 52))
  })).sort((a, b) => b.annual_cents - a.annual_cents);
  const totalByCurrency = {};
  for (const item of items) {
    totalByCurrency[item.currency] = (totalByCurrency[item.currency] || 0) + item.annual_cents;
  }
  return {
    items,
    total_annual_cents: totalByCurrency[BASE_CURRENCY] || 0,
    total_annual_by_currency: totalByCurrency,
    currency: BASE_CURRENCY,
    multi_currency_warning: multiCurrencyWarning(totalByCurrency)
  };
}
