// Imports
import { getDatabase } from '../db/database.js';
import { normalizeText } from '../utils/numberAndDate.js';
import { csvTextCell } from '../utils/importSecurity.js';
import { uncategorizedTransferLikeSql } from '../utils/transferLike.js';
import { BASE_CURRENCY, multiCurrencyWarning } from '../utils/currency.js';

// Helper Methods
function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Main Logic
// Subidas de preço: último pagamento de cada recorrente vs mediana dos anteriores
export function priceRises() {
  const db = getDatabase();
  const recurring = db.prepare(
    `SELECT r.*, COALESCE(a.currency, 'EUR') AS account_currency
     FROM recurring_payments r LEFT JOIN accounts a ON a.id = r.account_id
     WHERE r.is_active = 1 AND r.amount < 0`
  ).all();
  const rises = [];
  for (const item of recurring) {
    const keywords = (item.match_keywords || item.name)
      .split(',').map((k) => normalizeText(k).toUpperCase()).filter(Boolean);
    const txs = db.prepare(`
      SELECT t.date, t.amount, t.description FROM transactions t
      JOIN accounts a ON a.id = t.account_id
      WHERE t.amount < 0 AND COALESCE(a.currency, 'EUR') = ?
      ORDER BY t.date DESC LIMIT 200
    `).all(item.account_currency).filter((tx) => {
      const desc = normalizeText(tx.description).toUpperCase();
      return keywords.some((k) => desc.includes(k));
    }).slice(0, 8);
    if (txs.length < 3) continue;
    const [latest, ...previous] = txs;
    const previousMedian = median(previous.map((t) => Math.abs(t.amount)));
    const latestAbs = Math.abs(latest.amount);
    if (previousMedian > 0 && latestAbs > previousMedian * 1.02 && latestAbs - previousMedian >= 50) {
      rises.push({
        recurring_id: item.id,
        name: item.name,
        latest_amount: latest.amount,
        latest_date: latest.date,
        currency: String(item.account_currency).toUpperCase(),
        previous_median: -Math.round(previousMedian),
        increase_percent: Math.round(((latestAbs / previousMedian) - 1) * 1000) / 10
      });
    }
  }
  return rises;
}

// Despesa anómala: mês atual por categoria vs mediana dos 6 meses anteriores
export function anomalies(referenceDate = new Date()) {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT c.name AS category, COALESCE(a.currency, 'EUR') AS currency, substr(t.date, 1, 7) AS month,
      SUM(CASE WHEN t.type = 'EXPENSE' THEN -t.amount WHEN t.type = 'REFUND' THEN -t.amount ELSE 0 END) AS spent
    FROM transactions t
    JOIN categories c ON c.id = t.category_id
    JOIN accounts a ON a.id = t.account_id
    WHERE t.type IN ('EXPENSE', 'REFUND')
    GROUP BY c.name, a.currency, month
  `).all();
  const currentMonth = referenceDate.toISOString().slice(0, 7);
  const byCategory = new Map();
  for (const row of rows) {
    const key = `${row.category}|${String(row.currency).toUpperCase()}`;
    if (!byCategory.has(key)) byCategory.set(key, new Map());
    byCategory.get(key).set(row.month, row.spent);
  }
  const result = [];
  for (const [key, months] of byCategory) {
    const [category, currency] = key.split('|');
    const current = months.get(currentMonth) || 0;
    const previous = [...months.entries()]
      .filter(([month]) => month < currentMonth)
      .sort(([a], [b]) => b.localeCompare(a))
      .slice(0, 6)
      .map(([, spent]) => spent)
      .filter((spent) => spent > 0);
    if (previous.length < 3 || current <= 0) continue;
    const med = median(previous);
    if (med > 0 && current > med * 2 && current - med >= 5000) {
      result.push({
        category,
        currency,
        current_month_spent: current,
        previous_median: Math.round(med),
        ratio: Math.round((current / med) * 10) / 10
      });
    }
  }
  return result.sort((a, b) => b.ratio - a.ratio);
}

export function annualReport(year) {
  const db = getDatabase();
  const y = String(year);
  const byCategory = db.prepare(`
    SELECT COALESCE(c.name, 'Sem categoria') AS category, t.type,
      COALESCE(a.currency, 'EUR') AS currency,
      COUNT(*) AS count, SUM(t.amount) AS total
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    WHERE substr(t.date, 1, 4) = ?
    GROUP BY category, t.type, a.currency
    ORDER BY total ASC
  `).all(y);
  const byMonth = db.prepare(`
    SELECT substr(t.date, 1, 7) AS month,
      SUM(CASE WHEN t.amount > 0 AND t.type != 'TRANSFER' AND NOT ${uncategorizedTransferLikeSql()} THEN t.amount ELSE 0 END) AS income,
      SUM(CASE WHEN t.amount < 0 AND t.type != 'TRANSFER' AND NOT ${uncategorizedTransferLikeSql()} THEN t.amount ELSE 0 END) AS expense
    FROM transactions t JOIN accounts a ON a.id = t.account_id
    WHERE substr(t.date, 1, 4) = ? AND COALESCE(a.currency, 'EUR') = 'EUR'
    GROUP BY month ORDER BY month
  `).all(y);
  const totalsRows = db.prepare(`
    SELECT COALESCE(a.currency, 'EUR') AS currency, COUNT(*) AS count,
      COALESCE(SUM(CASE WHEN t.amount > 0 AND t.type != 'TRANSFER' AND NOT ${uncategorizedTransferLikeSql()} THEN t.amount ELSE 0 END), 0) AS income,
      COALESCE(SUM(CASE WHEN t.amount < 0 AND t.type != 'TRANSFER' AND NOT ${uncategorizedTransferLikeSql()} THEN t.amount ELSE 0 END), 0) AS expense
    FROM transactions t JOIN accounts a ON a.id = t.account_id
    WHERE substr(t.date, 1, 4) = ? GROUP BY a.currency
  `).all(y);
  const totalsByCurrency = Object.fromEntries(totalsRows.map((row) => {
    const { currency, ...rest } = row;
    return [String(currency).toUpperCase(), rest];
  }));
  const totals = totalsByCurrency[BASE_CURRENCY] || { count: 0, income: 0, expense: 0 };
  return {
    year: Number(y), totals, totals_by_currency: totalsByCurrency,
    currency: BASE_CURRENCY,
    multi_currency_warning: multiCurrencyWarning(totalsByCurrency),
    by_category: byCategory, by_month: byMonth
  };
}

export function annualCsv(year) {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT t.date, t.description, t.type, t.amount,
      COALESCE(a.currency, 'EUR') AS currency,
      a.name AS account, COALESCE(c.name, '') AS category, COALESCE(p.name, '') AS person
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN people p ON p.id = t.person_id
    WHERE substr(t.date, 1, 4) = ?
    ORDER BY t.date, t.id
  `).all(String(year));
  const escape = csvTextCell;
  const lines = ['Data;Descrição;Tipo;Valor;Moeda;Conta;Categoria;Pessoa/Entidade'];
  for (const row of rows) {
    lines.push([
      row.date, escape(row.description), row.type,
      (row.amount / 100).toFixed(2).replace('.', ','),
      String(row.currency).toUpperCase(),
      escape(row.account), escape(row.category), escape(row.person)
    ].join(';'));
  }
  return lines.join('\n');
}

// Custo por pessoa/entidade ao longo do tempo (série mensal, últimos 12 meses)
export function personCosts() {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT p.id AS person_id, p.name, COALESCE(a.currency, 'EUR') AS currency,
      substr(t.date, 1, 7) AS month,
      SUM(-t.amount) AS cost, COUNT(*) AS count
    FROM transactions t
    JOIN people p ON p.id = t.person_id
    JOIN accounts a ON a.id = t.account_id
    WHERE t.type = 'EXPENSE'
    GROUP BY p.id, a.currency, month
    ORDER BY p.name, month
  `).all();
  const byPerson = new Map();
  for (const row of rows) {
    if (!byPerson.has(row.person_id)) {
      byPerson.set(row.person_id, {
        person_id: row.person_id, name: row.name, total: 0,
        totals_by_currency: {}, currency: BASE_CURRENCY, months: []
      });
    }
    const person = byPerson.get(row.person_id);
    const currency = String(row.currency).toUpperCase();
    person.totals_by_currency[currency] = (person.totals_by_currency[currency] || 0) + row.cost;
    if (currency === BASE_CURRENCY) {
      person.total += row.cost;
      person.months.push({ month: row.month, cost: row.cost, count: row.count });
    }
  }
  return [...byPerson.values()]
    .map((p) => ({ ...p, months: p.months.slice(-12) }))
    .sort((a, b) => b.total - a.total);
}

export function getInsights() {
  return {
    price_rises: priceRises(),
    anomalies: anomalies(),
    person_costs: personCosts()
  };
}
