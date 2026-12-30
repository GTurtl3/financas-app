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

// Último mês (YYYY-MM) com movimentos: o Início abre aí, não num mês
// corrente vazio. MAX(date) usa o índice de data.
export function latestTransactionMonth() {
  const db = getDatabase();
  const row = db.prepare('SELECT MAX(date) AS latest FROM transactions').get();
  return row?.latest ? String(row.latest).slice(0, 7) : null;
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
  // Skip-scan recursivo sobre idx_transactions_date: salta de ano em ano
  // em vez de varrer os 60k movimentos (~20ms -> <1ms). `date > skip.d`
  // garante progresso/terminação mesmo com datas legadas não-ISO e o
  // DISTINCT final colapsa anos repetidos nesses casos; o conjunto de
  // anos é o mesmo do SELECT DISTINCT original. (A ordem das condições
  // importa: date >= limiar primeiro é o bound que o índice usa.)
  const rows = db.prepare(`
    WITH RECURSIVE skip(d) AS (
      SELECT MIN(date) FROM transactions WHERE length(date) >= 4
      UNION ALL
      SELECT (SELECT MIN(date) FROM transactions
        WHERE length(date) >= 4
          AND date >= printf('%04d', CAST(substr(skip.d, 1, 4) AS INTEGER) + 1)
          AND date > skip.d)
      FROM skip WHERE skip.d IS NOT NULL
    )
    SELECT DISTINCT CAST(substr(d, 1, 4) AS INTEGER) AS year
    FROM skip WHERE d IS NOT NULL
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

// Efeitos especializados por modo em JS (fragmentos fixos, nunca valores
// interpolados): antes cada linha avaliava CASE WHEN ? = 'CASH_FLOW' e a
// consulta por categoria repetia a expressão de despesa ~7x por linha.
// Modo desconhecido mantém a semântica REAL_COST, como o CASE original.
function incomeEffectSql(mode) {
  return mode === 'CASH_FLOW'
    ? `(CASE WHEN t.amount > 0 THEN t.amount ELSE 0 END)`
    : `(CASE WHEN t.type = 'INCOME' AND t.amount > 0 THEN t.amount ELSE 0 END)`;
}

function expenseEffectSql(mode) {
  return mode === 'CASH_FLOW'
    ? `(CASE WHEN t.amount < 0 THEN -t.amount ELSE 0 END)`
    : `(CASE WHEN t.type = 'EXPENSE' AND t.amount <= 0 THEN MAX(0, -t.amount - COALESCE(owed.split, 0))
        WHEN t.type = 'REFUND' AND t.amount >= 0 THEN -t.amount ELSE 0 END)`;
}

// Conta como categoria de despesa: forma simplificada equivalente a
// "expenseEffect > 0" (REAL_COST: -amount - split > 0; reembolso conta
// sempre), sem reavaliar a expressão completa.
function countsExpenseCategorySql(mode) {
  return mode === 'CASH_FLOW'
    ? `(CASE WHEN t.amount < 0 THEN 1 ELSE 0 END)`
    : `(CASE WHEN t.type = 'EXPENSE' AND t.amount < 0
          AND -t.amount > COALESCE(owed.split, 0) THEN 1
        WHEN t.type = 'REFUND' AND t.amount >= 0 THEN 1 ELSE 0 END)`;
}

// Categoria resolvida: reembolso sem categoria herda a do movimento ligado;
// acerto sem categoria em CASH_FLOW ganha categoria sintética.
function resolvedCategory(mode) {
  const synthetic = mode === 'CASH_FLOW'
    ? `t.type = 'DEBT_SETTLEMENT' AND t.category_id IS NULL` : '0';
  const refund = `t.type = 'REFUND' AND t.category_id IS NULL AND lt.category_id IS NOT NULL`;
  return {
    id: `(CASE WHEN ${refund} THEN lt.category_id WHEN ${synthetic} THEN 'DEBT_SETTLEMENT' ELSE t.category_id END)`,
    name: `(CASE WHEN ${refund} THEN lc.name WHEN ${synthetic} THEN 'Acertos de Dívida' ELSE CASE WHEN c.name IS NULL OR c.name = '' THEN 'Sem Categoria' ELSE c.name END END)`,
    color: `(CASE WHEN ${refund} THEN lc.color WHEN ${synthetic} THEN '#6366F1' ELSE CASE WHEN c.color IS NULL OR c.color = '' THEN '#94A3B8' ELSE c.color END END)`,
    type: `(CASE WHEN ${refund} THEN COALESCE(lc.type, 'EXPENSE') WHEN ${synthetic} THEN 'BOTH' ELSE c.type END)`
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
  const inc = incomeEffectSql(mode);
  const exp = expenseEffectSql(mode);
  const counts = countsExpenseCategorySql(mode);
  const key = `t.date || '-' || printf('%012d', t.id)`;
  // Ids excluídos em tabela temporária parametrizada (sem IN gigante);
  // sem excluídos (caso comum) nem a tabela nem o NOT IN por linha.
  const hasExcluded = Boolean(excludedIds && excludedIds.size > 0);
  if (hasExcluded) {
    db.exec('DROP TABLE IF EXISTS temp.stats_excluded_ids');
    db.exec('CREATE TEMP TABLE stats_excluded_ids (id INTEGER PRIMARY KEY)');
  }
  try {
    if (hasExcluded) {
      const insert = db.prepare('INSERT OR IGNORE INTO stats_excluded_ids (id) VALUES (?)');
      db.transaction(() => { for (const id of excludedIds) insert.run(id); })();
    }
    const where = hasExcluded
      ? `${whereClause} AND t.id NOT IN (SELECT id FROM stats_excluded_ids)`
      : whereClause;
    // Subconsulta interna calcula efeitos/first_key uma vez por linha;
    // a agregação externa só soma/conta (antes os efeitos repetiam-se
    // no SELECT e no WHERE de cada consulta).
    const run = (sql) => db.prepare(sql).all(...filterParams);

    const totals = run(
      `${ACCOUNTS_CTE}SELECT ${CURRENCY_EXPR} AS currency, SUM(${inc}) AS income,
         SUM(${exp}) AS expense, ${FIRST_KEY}
       ${JOINS_BASE} ${where} GROUP BY 1`
    );
    // Despesa e receita por categoria numa só passagem: somas/contagens
    // condicionais e first_key por lado (ordem de primeira ocorrência).
    const categories = (() => {
      const c = resolvedCategory(mode);
      return run(
        `${ACCOUNTS_CTE}SELECT currency, category_id, category_name, category_color, category_type,
            SUM(CASE WHEN counts_expense = 1 THEN expense_effect ELSE 0 END) AS expense_total,
            SUM(counts_expense) AS expense_count,
            MIN(CASE WHEN counts_expense = 1 THEN first_key END) AS expense_first_key,
            SUM(income_effect) AS income_total,
            SUM(CASE WHEN income_effect > 0 THEN 1 ELSE 0 END) AS income_count,
            MIN(CASE WHEN income_effect > 0 THEN first_key END) AS income_first_key
          FROM (
            SELECT ${CURRENCY_EXPR} AS currency, ${c.id} AS category_id,
              ${c.name} AS category_name, ${c.color} AS category_color,
              ${c.type} AS category_type,
              ${exp} AS expense_effect, ${inc} AS income_effect,
              ${counts} AS counts_expense, ${key} AS first_key
            ${JOINS_CATEGORY} ${where}
          ) GROUP BY 1, 2`
      );
    })();
    const expenseCategories = categories
      .filter((r) => r.expense_count > 0)
      .map((r) => ({ ...r, total_amount: r.expense_total, transaction_count: r.expense_count, first_key: r.expense_first_key }));
    const incomeCategories = categories
      .filter((r) => r.income_count > 0)
      .map((r) => ({ ...r, total_amount: r.income_total, transaction_count: r.income_count, first_key: r.income_first_key }));
    const profiles = run(
      `${ACCOUNTS_CTE}SELECT currency, person_id, name, type,
          SUM(expense_effect) AS total_spent, SUM(income_effect) AS total_received,
          COUNT(*) AS transaction_count, MIN(first_key) AS first_key
        FROM (
          SELECT ${CURRENCY_EXPR} AS currency, t.person_id AS person_id,
            CASE WHEN p.name IS NULL OR p.name = '' THEN 'Perfil #' || t.person_id ELSE p.name END AS name,
            CASE WHEN p.type IS NULL OR p.type = '' THEN 'PERSON' ELSE p.type END AS type,
            ${exp} AS expense_effect, ${inc} AS income_effect, ${key} AS first_key
          ${JOINS_PROFILE} ${where}
        )
        WHERE person_id IS NOT NULL AND (income_effect <> 0 OR expense_effect <> 0)
        GROUP BY 1, 2`
    );
    const tags = run(
      `${ACCOUNTS_CTE}SELECT currency, tag_id, name, color,
          SUM(expense_effect) AS total_spent, SUM(income_effect) AS total_received,
          COUNT(*) AS transaction_count, MIN(first_key) AS first_key
        FROM (
          SELECT ${CURRENCY_EXPR} AS currency, tg.id AS tag_id, tg.name AS name, tg.color AS color,
            ${exp} AS expense_effect, ${inc} AS income_effect, ${key} AS first_key
          ${JOINS_BASE}
          JOIN transaction_tags tt ON tt.transaction_id = t.id
          JOIN tags tg ON tg.id = tt.tag_id
          ${where}
        )
        WHERE income_effect <> 0 OR expense_effect <> 0
        GROUP BY 1, 2`
    );
    const monthly = run(
      `${ACCOUNTS_CTE}SELECT currency, month,
          SUM(income_effect) AS income, SUM(expense_effect) AS expense
        FROM (
          SELECT ${CURRENCY_EXPR} AS currency, substr(t.date, 1, 7) AS month,
            ${inc} AS income_effect, ${exp} AS expense_effect
          ${JOINS_BASE} ${where}
        )
        WHERE income_effect <> 0 OR expense_effect <> 0
        GROUP BY 1, 2`
    );
    return { totals, expenseCategories, incomeCategories, profiles, tags, monthly };
  } finally {
    if (hasExcluded) db.exec('DROP TABLE IF EXISTS temp.stats_excluded_ids');
  }
}
