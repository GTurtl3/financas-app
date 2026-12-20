// Imports
import { getDatabase } from '../db/database.js';

// --- Helpers ---
const GENERIC_PREFIXES = [
  'COMPRA', 'PAGAMENTO', 'PAG', 'TRF', 'TRANSFERENCIA', 'TRANSFERÊNCIA',
  'LEVANTAMENTO', 'MBWAY', 'MB WAY', 'DEBITO', 'DÉBITO', 'CREDITO', 'CRÉDITO',
  'DEPOSITO', 'DEPÓSITO', 'COMISSAO', 'COMISSÃO', 'JUROS', 'SALARIO', 'SALÁRIO',
  'REEMBOLSO', 'ESTORNO', 'ANULACAO', 'ANULAÇÃO', 'IMPOSTO', 'SEGURO',
  'PRESTACAO', 'PRESTAÇÃO', 'TOP-UP', 'TOPUP', 'ATM', 'POS', 'DD', 'SDD'
];

function rows(db, sql) {
  try { return db.prepare(sql).all(); } catch { return []; }
}

function one(db, sql, fallback = {}) {
  try { return db.prepare(sql).get() || fallback; } catch { return fallback; }
}

function countMap(list, key = 'key') {
  return Object.fromEntries(list.map((row) => [String(row[key] ?? 'unknown'), row.n]));
}

function amountBuckets(db) {
  const row = one(db, `SELECT
    SUM(CASE WHEN ABS(amount) < 1000 THEN 1 ELSE 0 END) AS lt_10,
    SUM(CASE WHEN ABS(amount) >= 1000 AND ABS(amount) < 5000 THEN 1 ELSE 0 END) AS from_10_to_50,
    SUM(CASE WHEN ABS(amount) >= 5000 AND ABS(amount) < 20000 THEN 1 ELSE 0 END) AS from_50_to_200,
    SUM(CASE WHEN ABS(amount) >= 20000 AND ABS(amount) < 100000 THEN 1 ELSE 0 END) AS from_200_to_1000,
    SUM(CASE WHEN ABS(amount) >= 100000 AND ABS(amount) < 1000000 THEN 1 ELSE 0 END) AS from_1000_to_10000,
    SUM(CASE WHEN ABS(amount) >= 1000000 THEN 1 ELSE 0 END) AS gte_10000
    FROM transactions`);
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value || 0]));
}

function descriptionShape(db) {
  // Só forma e prefixos genéricos de uma lista fechada. Nunca devolve
  // descrições, comerciantes, nomes ou qualquer texto livre do utilizador.
  const descriptions = rows(db, 'SELECT description FROM transactions WHERE category_id IS NULL');
  const prefixes = {};
  const wordCounts = { one: 0, two_to_three: 0, four_to_six: 0, seven_plus: 0 };
  const lengths = { up_to_20: 0, from_21_to_40: 0, from_41_to_80: 0, over_80: 0 };
  let withDigits = 0;
  let mostlyUppercase = 0;
  for (const { description } of descriptions) {
    const text = String(description || '').trim();
    const upper = text.toLocaleUpperCase('pt-PT');
    const prefix = GENERIC_PREFIXES.find((candidate) => upper === candidate
      || upper.startsWith(`${candidate} `) || upper.startsWith(`${candidate}-`));
    if (prefix) prefixes[prefix] = (prefixes[prefix] || 0) + 1;
    const words = text ? text.split(/\s+/).length : 0;
    if (words <= 1) wordCounts.one += 1;
    else if (words <= 3) wordCounts.two_to_three += 1;
    else if (words <= 6) wordCounts.four_to_six += 1;
    else wordCounts.seven_plus += 1;
    if (text.length <= 20) lengths.up_to_20 += 1;
    else if (text.length <= 40) lengths.from_21_to_40 += 1;
    else if (text.length <= 80) lengths.from_41_to_80 += 1;
    else lengths.over_80 += 1;
    if (/\d/.test(text)) withDigits += 1;
    const letters = text.replace(/[^A-Za-zÀ-ÿ]/g, '');
    if (letters && letters === letters.toLocaleUpperCase('pt-PT')) mostlyUppercase += 1;
  }
  return {
    uncategorized_total: descriptions.length,
    generic_prefixes: prefixes,
    word_counts: wordCounts,
    length_buckets: lengths,
    with_digits: withDigits,
    mostly_uppercase: mostlyUppercase
  };
}

// --- Public API ---
export function buildAnonymizedDiagnostic() {
  const db = getDatabase();
  const totals = one(db, `SELECT COUNT(*) AS transactions,
    SUM(CASE WHEN category_id IS NULL THEN 1 ELSE 0 END) AS uncategorized,
    SUM(CASE WHEN person_id IS NOT NULL THEN 1 ELSE 0 END) AS with_person,
    SUM(CASE WHEN linked_transaction_id IS NOT NULL THEN 1 ELSE 0 END) AS linked,
    SUM(CASE WHEN amount = 0 THEN 1 ELSE 0 END) AS zero_amount,
    SUM(CASE WHEN date NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' THEN 1 ELSE 0 END) AS invalid_date_shape
    FROM transactions`);
  const accounts = rows(db, `SELECT a.type, a.parser_type, a.currency, a.is_active,
      COUNT(t.id) AS transactions,
      SUM(CASE WHEN t.id IS NOT NULL AND t.category_id IS NULL THEN 1 ELSE 0 END) AS uncategorized,
      MIN(CAST(substr(t.date, 1, 4) AS INTEGER)) AS first_year,
      MAX(CAST(substr(t.date, 1, 4) AS INTEGER)) AS last_year
    FROM accounts a LEFT JOIN transactions t ON t.account_id = a.id
    GROUP BY a.id ORDER BY a.id`).map((account, index) => ({
    ref: `A${index + 1}`,
    type: account.type,
    parser_type: account.parser_type,
    currency: account.currency,
    active: Boolean(account.is_active),
    transactions: account.transactions,
    uncategorized: account.uncategorized || 0,
    first_year: account.first_year,
    last_year: account.last_year
  }));

  return {
    schema: 'financas-anonymized-diagnostic-v1',
    generated_year_month: new Date().toISOString().slice(0, 7),
    privacy: {
      contains: ['aggregate_counts', 'years_only', 'amount_buckets', 'generic_description_prefixes'],
      excludes: ['descriptions', 'notes', 'names', 'account_names', 'ibans', 'exact_amounts', 'exact_dates', 'rule_keywords', 'file_names']
    },
    accounts: {
      total: accounts.length,
      by_type: countMap(rows(db, 'SELECT type AS key, COUNT(*) AS n FROM accounts GROUP BY type')),
      by_parser: countMap(rows(db, 'SELECT parser_type AS key, COUNT(*) AS n FROM accounts GROUP BY parser_type')),
      items: accounts
    },
    transactions: {
      total: totals.transactions || 0,
      uncategorized: totals.uncategorized || 0,
      with_person: totals.with_person || 0,
      linked: totals.linked || 0,
      zero_amount: totals.zero_amount || 0,
      invalid_date_shape: totals.invalid_date_shape || 0,
      by_type: countMap(rows(db, 'SELECT type AS key, COUNT(*) AS n FROM transactions GROUP BY type')),
      by_source: countMap(rows(db, 'SELECT source AS key, COUNT(*) AS n FROM transactions GROUP BY source')),
      by_year: countMap(rows(db, "SELECT substr(date, 1, 4) AS key, COUNT(*) AS n FROM transactions GROUP BY key ORDER BY key")),
      amount_buckets_eur: amountBuckets(db),
      exact_duplicate_groups: one(db, `SELECT COUNT(*) AS n FROM (
        SELECT 1 FROM transactions GROUP BY account_id, date, amount, description HAVING COUNT(*) > 1)`).n || 0,
      duplicate_hash_groups: one(db, `SELECT COUNT(*) AS n FROM (
        SELECT 1 FROM transactions WHERE external_hash IS NOT NULL
        GROUP BY external_hash HAVING COUNT(*) > 1)`).n || 0
    },
    organization: {
      categories: one(db, 'SELECT COUNT(*) AS n FROM categories').n || 0,
      categories_by_type: countMap(rows(db, 'SELECT type AS key, COUNT(*) AS n FROM categories GROUP BY type')),
      tags: one(db, 'SELECT COUNT(*) AS n FROM tags').n || 0,
      tagged_transactions: one(db, 'SELECT COUNT(DISTINCT transaction_id) AS n FROM transaction_tags').n || 0,
      people_and_entities: one(db, 'SELECT COUNT(*) AS n FROM people').n || 0,
      people_by_type: countMap(rows(db, 'SELECT type AS key, COUNT(*) AS n FROM people GROUP BY type')),
      rules: one(db, 'SELECT COUNT(*) AS n FROM categorization_rules').n || 0,
      rules_active: one(db, 'SELECT COUNT(*) AS n FROM categorization_rules WHERE is_active = 1').n || 0,
      rules_by_match_type: countMap(rows(db, 'SELECT match_type AS key, COUNT(*) AS n FROM categorization_rules GROUP BY match_type')),
      uncategorized_description_shape: descriptionShape(db)
    },
    imports: {
      quarantine_by_status: countMap(rows(db, 'SELECT status AS key, COUNT(*) AS n FROM import_quarantine GROUP BY status')),
      quarantine_by_reason: countMap(rows(db, 'SELECT reason AS key, COUNT(*) AS n FROM import_quarantine GROUP BY reason')),
      quarantine_by_year: countMap(rows(db, "SELECT substr(date, 1, 4) AS key, COUNT(*) AS n FROM import_quarantine GROUP BY key ORDER BY key")),
      profiles_by_format: countMap(rows(db, 'SELECT format AS key, COUNT(*) AS n FROM import_profiles GROUP BY format'))
    },
    review: {
      recurring_total: one(db, 'SELECT COUNT(*) AS n FROM recurring_payments').n || 0,
      recurring_by_periodicity: countMap(rows(db, 'SELECT periodicity AS key, COUNT(*) AS n FROM recurring_payments GROUP BY periodicity')),
      duplicate_dismissals: one(db, 'SELECT COUNT(*) AS n FROM duplicate_dismissals').n || 0,
      recurring_dismissals: one(db, 'SELECT COUNT(*) AS n FROM recurring_dismissals').n || 0
    }
  };
}
