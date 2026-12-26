// Imports
import { getDatabase } from '../db/database.js';
import * as tagRepo from './tagRepository.js';

// Helper Methods
function buildStatsWhereClause({ startDate, endDate, accountIds }) {
  const conditions = [`t.type != 'TRANSFER'`];
  const params = [];

  if (startDate) {
    conditions.push('t.date >= ?');
    params.push(startDate);
  }
  if (endDate) {
    conditions.push('t.date <= ?');
    params.push(endDate);
  }
  if (Array.isArray(accountIds) && accountIds.length > 0) {
    const placeholders = accountIds.map(() => '?').join(', ');
    conditions.push(`t.account_id IN (${placeholders})`);
    params.push(...accountIds);
  }

  return {
    whereClause: `WHERE ${conditions.join(' AND ')}`,
    params
  };
}

// Helper Methods
function hydrateTagsInChunks(rows, chunkSize = 500) {
  if (rows.length === 0) return rows;
  const fullMap = new Map();

  for (let i = 0; i < rows.length; i += chunkSize) {
    const ids = rows.slice(i, i + chunkSize).map((r) => r.id);
    const chunkMap = tagRepo.findTagsForTransactions(ids);
    for (const [txId, tags] of chunkMap.entries()) {
      fullMap.set(txId, tags);
    }
  }

  return rows.map((row) => ({ ...row, tags: fullMap.get(row.id) || [] }));
}

// Main Logic
export function findTransactionsForStats(filters = {}, { includeTags = true, light = false } = {}) {
  if (light) {
    const db = getDatabase();
    const { whereClause, params } = buildStatsWhereClause(filters);
    return db.prepare(`
      SELECT t.id, t.account_id, t.category_id, t.person_id, t.date, t.amount,
        t.type, t.description,
        COALESCE(a.currency, 'EUR') AS account_currency,
        c.type AS category_type,
        COALESCE(owed.split, 0) AS owed_to_me_split
      FROM transactions t
      LEFT JOIN accounts a ON a.id = t.account_id
      LEFT JOIN categories c ON c.id = t.category_id
      LEFT JOIN (
        SELECT transaction_id, SUM(amount) AS split FROM debts
        WHERE direction = 'OWED_TO_ME' GROUP BY transaction_id
      ) owed ON owed.transaction_id = t.id
      ${whereClause}
      ORDER BY t.date ASC, t.id ASC
    `).all(...params);
  }
  const db = getDatabase();
  const { whereClause, params } = buildStatsWhereClause(filters);

  const rows = db.prepare(`
    SELECT
      t.id,
      t.account_id,
      t.category_id,
      t.person_id,
      t.date,
      t.amount,
      t.type,
      t.description,
      t.linked_transaction_id,
      COALESCE(a.currency, 'EUR') AS account_currency,
      c.name AS category_name,
      c.color AS category_color,
      c.type AS category_type,
      p.name AS person_name,
      p.type AS person_type,
      lt.category_id AS linked_category_id,
      lc.name AS linked_category_name,
      lc.color AS linked_category_color,
      lc.type AS linked_category_type,
      COALESCE(owed.split, 0) AS owed_to_me_split
    FROM transactions t
    LEFT JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN people p ON p.id = t.person_id
    LEFT JOIN transactions lt ON lt.id = t.linked_transaction_id
    LEFT JOIN categories lc ON lc.id = lt.category_id
    LEFT JOIN (
      SELECT transaction_id, SUM(amount) AS split FROM debts
      WHERE direction = 'OWED_TO_ME' GROUP BY transaction_id
    ) owed ON owed.transaction_id = t.id
    ${whereClause}
    ORDER BY t.date ASC, t.id ASC
  `).all(...params);

  return includeTags ? hydrateTagsInChunks(rows) : rows;
}

export function findRecentTransactions(limit = 8) {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT
      t.*,
      a.name AS account_name,
      c.name AS category_name,
      c.color AS category_color,
      p.name AS person_name
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN people p ON p.id = t.person_id
    ORDER BY t.date DESC, t.id DESC
    LIMIT ?
  `).all(limit);

  return hydrateTagsInChunks(rows);
}

export function countUncategorizedTransactions() {
  const db = getDatabase();
  const row = db.prepare(`
    SELECT COUNT(*) AS total
    FROM transactions
    WHERE category_id IS NULL
      AND type IN ('EXPENSE', 'INCOME')
  `).get();
  return row.total;
}

export function findAvailableYears() {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT DISTINCT CAST(substr(date, 1, 4) AS INTEGER) AS year
    FROM transactions
    WHERE length(date) >= 4
    ORDER BY year DESC
  `).all();

  return rows
    .map((r) => r.year)
    .filter((y) => Number.isInteger(y) && y > 1900);
}
// Transferências excluídas das estatísticas, para auditoria/reconciliação.
export function findTransfersForAudit({ startDate, endDate, accountIds } = {}) {
  const db = getDatabase();
  const conditions = [`t.type = 'TRANSFER'`];
  const params = [];
  if (startDate) { conditions.push('t.date >= ?'); params.push(startDate); }
  if (endDate) { conditions.push('t.date <= ?'); params.push(endDate); }
  if (Array.isArray(accountIds) && accountIds.length > 0) {
    conditions.push(`t.account_id IN (${accountIds.map(() => '?').join(', ')})`);
    params.push(...accountIds);
  }
  return db.prepare(`SELECT t.id, t.account_id, t.date, t.amount, t.type, t.description,
      COALESCE(a.currency, 'EUR') AS account_currency
    FROM transactions t LEFT JOIN accounts a ON a.id = t.account_id
    WHERE ${conditions.join(' AND ')} ORDER BY t.date ASC, t.id ASC`).all(...params);
}

// Links de correspondência não rejeitados (real vs. bruto, PR2).
export function findTransactionLinks() {
  const db = getDatabase();
  const exists = db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='transaction_links'").get();
  if (!exists) return [];
  return db.prepare(`SELECT link_type, source_tx_id, target_tx_id,
    allocated_cents, status FROM transaction_links WHERE status != 'REJECTED'`).all();
}

// --- Agregações pesadas do overview em SQL parametrizado ---
// Espelham calculateMovementEffect/resolveCategoryMetadata (stats/effects.js):
// modo, datas, contas e ids excluídos (pares internos detetados) são sempre
// parâmetros — nunca interpolação de valores. first_key preserva a ordem de
// primeira ocorrência (data/id) para desempatar como a versão em memória.
const CURRENCY_EXPR = `COALESCE(a.currency, 'EUR')`;
const ACCOUNTS_CTE = `WITH acc AS MATERIALIZED (
  SELECT id, CASE WHEN UPPER(TRIM(COALESCE(currency, 'EUR'))) GLOB '[A-Z][A-Z][A-Z]'
    THEN UPPER(TRIM(currency)) ELSE 'EUR' END AS currency FROM accounts
) `;
const FIRST_KEY = `MIN(t.date || '-' || printf('%012d', t.id)) AS first_key`;

function incomeEffect(mode) {
  return {
    sql: `(CASE WHEN ? = 'CASH_FLOW' THEN CASE WHEN t.amount > 0 THEN t.amount ELSE 0 END
      WHEN t.type = 'INCOME' AND t.amount > 0 THEN t.amount ELSE 0 END)`,
    params: [mode]
  };
}

function expenseEffect(mode) {
  return {
    sql: `(CASE WHEN ? = 'CASH_FLOW' THEN CASE WHEN t.amount < 0 THEN -t.amount ELSE 0 END
      WHEN t.type = 'EXPENSE' AND t.amount <= 0 THEN MAX(0, -t.amount - COALESCE(owed.split, 0))
      WHEN t.type = 'REFUND' AND t.amount >= 0 THEN -t.amount ELSE 0 END)`,
    params: [mode]
  };
}

function countsExpenseCategory(mode) {
  const a = expenseEffect(mode);
  const b = expenseEffect(mode);
  return {
    sql: `(CASE WHEN ? = 'CASH_FLOW' THEN ${a.sql} > 0
      WHEN t.type = 'EXPENSE' THEN ${b.sql} > 0
      WHEN t.type = 'REFUND' AND t.amount >= 0 THEN 1 ELSE 0 END)`,
    params: [mode, ...a.params, ...b.params]
  };
}

// Categoria resolvida: reembolso sem categoria herda a do movimento ligado;
// acerto sem categoria em CASH_FLOW ganha categoria sintética.
function resolvedCategory(mode) {
  const synthetic = `? = 'CASH_FLOW' AND t.type = 'DEBT_SETTLEMENT' AND t.category_id IS NULL`;
  const refund = `t.type = 'REFUND' AND t.category_id IS NULL AND lt.category_id IS NOT NULL`;
  return {
    id: { sql: `(CASE WHEN ${refund} THEN lt.category_id WHEN ${synthetic} THEN 'DEBT_SETTLEMENT' ELSE t.category_id END)`, params: [mode] },
    name: { sql: `(CASE WHEN ${refund} THEN lc.name WHEN ${synthetic} THEN 'Acertos de Dívida' ELSE CASE WHEN c.name IS NULL OR c.name = '' THEN 'Sem Categoria' ELSE c.name END END)`, params: [mode] },
    color: { sql: `(CASE WHEN ${refund} THEN lc.color WHEN ${synthetic} THEN '#6366F1' ELSE CASE WHEN c.color IS NULL OR c.color = '' THEN '#94A3B8' ELSE c.color END END)`, params: [mode] },
    type: { sql: `(CASE WHEN ${refund} THEN COALESCE(lc.type, 'EXPENSE') WHEN ${synthetic} THEN 'BOTH' ELSE c.type END)`, params: [mode] }
  };
}

// Joins mínimos por consulta: totais/mensal não precisam de categorias nem
// pessoas; só a consulta por categoria resolve movimento ligado.
const OWED_JOIN = `
    LEFT JOIN (
      SELECT transaction_id, SUM(amount) AS split FROM debts
      WHERE direction = 'OWED_TO_ME' GROUP BY transaction_id
    ) owed ON owed.transaction_id = t.id`;
const JOINS_BASE = `
    FROM transactions t
    LEFT JOIN acc a ON a.id = t.account_id${OWED_JOIN}`;
const JOINS_CATEGORY = `
    FROM transactions t
    LEFT JOIN acc a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN transactions lt ON lt.id = t.linked_transaction_id
    LEFT JOIN categories lc ON lc.id = lt.category_id${OWED_JOIN}`;
const JOINS_PROFILE = `
    FROM transactions t
    LEFT JOIN acc a ON a.id = t.account_id
    LEFT JOIN people p ON p.id = t.person_id${OWED_JOIN}`;

export function aggregateOverview(filters = {}, mode = 'REAL_COST', excludedIds = new Set()) {
  const db = getDatabase();
  const { whereClause, params: filterParams } = buildStatsWhereClause(filters);
  // Ids excluídos em tabela temporária parametrizada (sem IN gigante).
  db.exec('DROP TABLE IF EXISTS temp.stats_excluded_ids');
  db.exec('CREATE TEMP TABLE stats_excluded_ids (id INTEGER PRIMARY KEY)');
  try {
    const insert = db.prepare('INSERT OR IGNORE INTO stats_excluded_ids (id) VALUES (?)');
    db.transaction(() => { for (const id of excludedIds) insert.run(id); })();
    const where = `${whereClause} AND t.id NOT IN (SELECT id FROM stats_excluded_ids)`;
    // Ordem dos placeholders no texto: SELECT, filtros do WHERE, condição extra.
    const run = (select, extraWhere, groupBy, selectParts, extraParts = [], joins = JOINS_BASE) => {
      const sql = `${ACCOUNTS_CTE}SELECT ${select} ${joins} ${where} ${extraWhere} GROUP BY ${groupBy}`;
      const params = [
        ...selectParts.flatMap((part) => part.params),
        ...filterParams,
        ...extraParts.flatMap((part) => part.params)
      ];
      return db.prepare(sql).all(...params);
    };
    const inc = () => incomeEffect(mode);
    const exp = () => expenseEffect(mode);

    const totals = run(
      `${CURRENCY_EXPR} AS currency, SUM(${inc().sql}) AS income, SUM(${exp().sql}) AS expense, ${FIRST_KEY}`,
      '', '1', [inc(), exp()]
    );
    // Despesa e receita por categoria numa só passagem: somas/contagens
    // condicionais e first_key por lado (ordem de primeira ocorrência).
    const categories = (() => {
      const c = resolvedCategory(mode);
      const e1 = exp(); const i1 = inc();
      const counts = countsExpenseCategory(mode);
      const i2 = inc();
      const key = `t.date || '-' || printf('%012d', t.id)`;
      const sql = `${ACCOUNTS_CTE}SELECT ${CURRENCY_EXPR} AS currency, ${c.id.sql} AS category_id,
          ${c.name.sql} AS category_name, ${c.color.sql} AS category_color,
          ${c.type.sql} AS category_type,
          SUM(CASE WHEN ${counts.sql} = 1 THEN ${e1.sql} ELSE 0 END) AS expense_total,
          SUM(${counts.sql}) AS expense_count,
          MIN(CASE WHEN ${counts.sql} = 1 THEN ${key} END) AS expense_first_key,
          SUM(CASE WHEN ${i1.sql} > 0 THEN ${i2.sql} ELSE 0 END) AS income_total,
          SUM(CASE WHEN ${i1.sql} > 0 THEN 1 ELSE 0 END) AS income_count,
          MIN(CASE WHEN ${i1.sql} > 0 THEN ${key} END) AS income_first_key
        ${JOINS_CATEGORY} ${where}
        GROUP BY 1, 2`;
      const params = [
        ...c.id.params, ...c.name.params, ...c.color.params, ...c.type.params,
        ...counts.params, ...e1.params, ...counts.params, ...counts.params,
        ...i1.params, ...i2.params, ...i1.params, ...i1.params,
        ...filterParams
      ];
      return db.prepare(sql).all(...params);
    })();
    const expenseCategories = categories
      .filter((r) => r.expense_count > 0)
      .map((r) => ({ ...r, total_amount: r.expense_total, transaction_count: r.expense_count, first_key: r.expense_first_key }));
    const incomeCategories = categories
      .filter((r) => r.income_count > 0)
      .map((r) => ({ ...r, total_amount: r.income_total, transaction_count: r.income_count, first_key: r.income_first_key }));
    const profiles = run(
      `${CURRENCY_EXPR} AS currency, t.person_id AS person_id,
       CASE WHEN p.name IS NULL OR p.name = '' THEN 'Perfil #' || t.person_id ELSE p.name END AS name,
       CASE WHEN p.type IS NULL OR p.type = '' THEN 'PERSON' ELSE p.type END AS type,
       SUM(${exp().sql}) AS total_spent, SUM(${inc().sql}) AS total_received,
       COUNT(*) AS transaction_count, ${FIRST_KEY}`,
      `AND t.person_id IS NOT NULL AND (${inc().sql} <> 0 OR ${exp().sql} <> 0)`,
      '1, 2', [exp(), inc()], [inc(), exp()], JOINS_PROFILE
    );
    const tags = (() => {
      const e1 = exp(); const i1 = inc(); const i2 = inc(); const e2 = exp();
      const sql = `${ACCOUNTS_CTE}SELECT ${CURRENCY_EXPR} AS currency, tg.id AS tag_id, tg.name AS name, tg.color AS color,
          SUM(${e1.sql}) AS total_spent, SUM(${i1.sql}) AS total_received,
          COUNT(*) AS transaction_count, ${FIRST_KEY}
        ${JOINS_BASE}
        JOIN transaction_tags tt ON tt.transaction_id = t.id
        JOIN tags tg ON tg.id = tt.tag_id
        ${where} AND (${i2.sql} <> 0 OR ${e2.sql} <> 0)
        GROUP BY 1, 2`;
      return db.prepare(sql).all(...e1.params, ...i1.params, ...filterParams, ...i2.params, ...e2.params);
    })();
    const monthly = run(
      `${CURRENCY_EXPR} AS currency, substr(t.date, 1, 7) AS month,
       SUM(${inc().sql}) AS income, SUM(${exp().sql}) AS expense`,
      `AND (${inc().sql} <> 0 OR ${exp().sql} <> 0)`,
      '1, 2', [inc(), exp()], [inc(), exp()]
    );
    return { totals, expenseCategories, incomeCategories, profiles, tags, monthly };
  } finally {
    db.exec('DROP TABLE IF EXISTS temp.stats_excluded_ids');
  }
}
