// Listagem de movimentos: filtros, ordenação e leitura por id (ADR 006).
// Extraído de transactionRepository.js sem mudança de comportamento;
// transactionRepository re-exporta findAll/findIdsByFilters/findById.
import { getDatabase } from '../../db/database.js';
import * as tagRepo from '../tagRepository.js';
import * as accountRepo from '../accountRepository.js';

// Variables
// Whitelist de ordenação: a chave vem do cliente, a expressão SQL nunca.
const SORT_COLUMN_MAP = {
  date: 't.date',
  description: 'LOWER(t.description)',
  amount: 't.amount',
  account: 'LOWER(a.name)',
  category: 'LOWER(c.name)',
  type: 't.type'
};

// Helper Methods
function buildOrderByClause(sortBy, sortDir) {
  const column = SORT_COLUMN_MAP[sortBy];
  if (!column) {
    return 'ORDER BY t.date DESC, t.id DESC';
  }
  const direction = String(sortDir || '').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  if (sortBy === 'account' || sortBy === 'category' || sortBy === 'type') {
    // Sem categoria fica sempre no fim; dentro do grupo, mais recentes primeiro.
    const nullsLast = sortBy === 'category' ? '(c.name IS NULL) ASC, ' : '';
    return `ORDER BY ${nullsLast}${column} ${direction}, t.date DESC, t.id DESC`;
  }
  return `ORDER BY ${column} ${direction}, t.id ${direction}`;
}

function buildFilterClause(filters) {
  const conditions = [];
  const params = [];

  if (filters.accountId) {
    conditions.push('t.account_id = ?');
    params.push(filters.accountId);
  }
  if (filters.categoryId) {
    conditions.push('t.category_id = ?');
    params.push(filters.categoryId);
  }
  if (filters.personId) {
    conditions.push('t.person_id = ?');
    params.push(filters.personId);
  }
  if (filters.tagId) {
    conditions.push('EXISTS (SELECT 1 FROM transaction_tags tt WHERE tt.transaction_id = t.id AND tt.tag_id = ?)');
    params.push(filters.tagId);
  }
  if (filters.type) {
    conditions.push('t.type = ?');
    params.push(filters.type);
  }
  if (filters.startDate) {
    conditions.push('t.date >= ?');
    params.push(filters.startDate);
  }
  if (filters.endDate) {
    conditions.push('t.date <= ?');
    params.push(filters.endDate);
  }
  if (filters.uncategorized === true) {
    conditions.push('t.category_id IS NULL AND t.type NOT IN (\'TRANSFER\', \'DEBT_SETTLEMENT\')');
  }
  if (filters.search) {
    // Sem acentos, com %/_ escapados, e também por conta/categoria/pessoa/tag.
    const term = `%${String(filters.search).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\\%_]/g, '\\$&')}%`;
    conditions.push(`(
      unaccent_lower(t.description) LIKE ? ESCAPE '\\'
      OR unaccent_lower(t.notes) LIKE ? ESCAPE '\\'
      OR unaccent_lower(a.name) LIKE ? ESCAPE '\\'
      OR unaccent_lower(c.name) LIKE ? ESCAPE '\\'
      OR unaccent_lower(p.name) LIKE ? ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM transaction_tags tt JOIN tags tg ON tg.id = tt.tag_id
                 WHERE tt.transaction_id = t.id AND unaccent_lower(tg.name) LIKE ? ESCAPE '\\')
    )`);
    params.push(term, term, term, term, term, term);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return { whereClause, params };
}

// Main Logic
export function findAll(filters = {}, { limit = 50, offset = 0, sortBy = 'date', sortDir = 'desc' } = {}) {
  const db = getDatabase();
  const { whereClause, params } = buildFilterClause(filters);
  const orderByClause = buildOrderByClause(sortBy, sortDir);

  const items = db.prepare(`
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
    ${whereClause}
    ${orderByClause}
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  const countRow = db.prepare(`
    SELECT
      COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN t.amount > 0 AND t.type != 'TRANSFER' THEN t.amount ELSE 0 END), 0) AS income,
      COALESCE(SUM(CASE WHEN t.amount < 0 AND t.type != 'TRANSFER' THEN -t.amount ELSE 0 END), 0) AS expense
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN people p ON p.id = t.person_id
    ${whereClause}
  `).get(...params);

  const tagMap = tagRepo.findTagsForTransactions(items.map((tx) => tx.id));
  const hydratedItems = items.map((tx) => ({ ...tx, tags: tagMap.get(tx.id) || [] }));

  // Contexto de saldo (todo o histórico, conta escolhida ou todas):
  // saldo atual = saldo inicial + balanço sem transferências
  // + transferências excluídas desse balanço + ajuste de extrato.
  // A UI só apresenta a fórmula quando os filtros são comparáveis.
  const accounts = filters.accountId
    ? [accountRepo.findByIdWithBalance(filters.accountId)].filter(Boolean)
    : accountRepo.findAllWithBalance();
  const transferRow = filters.accountId
    ? db.prepare(`SELECT COALESCE(SUM(amount), 0) AS net FROM transactions
        WHERE type = 'TRANSFER' AND account_id = ?`).get(filters.accountId)
    : db.prepare(`SELECT COALESCE(SUM(amount), 0) AS net FROM transactions
        WHERE type = 'TRANSFER'`).get();
  const initialBalance = accounts.reduce((sum, account) => sum + account.initial_balance, 0);
  const computedBalance = accounts.reduce((sum, account) => sum + account.computed_balance, 0);
  const currentBalance = accounts.reduce((sum, account) => sum + account.current_balance, 0);
  const balanceContext = {
    account_id: filters.accountId ? Number(filters.accountId) : null,
    initial_balance: initialBalance,
    transfer_net: transferRow.net,
    statement_adjustment: currentBalance - computedBalance,
    current_balance: currentBalance
  };

  return {
    items: hydratedItems,
    total: countRow.total,
    summary: {
      income: countRow.income,
      expense: countRow.expense,
      net: countRow.income - countRow.expense,
      balance_context: balanceContext
    }
  };
}

export function findIdsByFilters(filters = {}) {
  const db = getDatabase();
  const { whereClause, params } = buildFilterClause(filters);
  return db.prepare(`SELECT t.id FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN people p ON p.id = t.person_id
    ${whereClause} ORDER BY t.id ASC`).all(...params).map((r) => r.id);
}

export function findById(id) {
  const db = getDatabase();
  const tx = db.prepare(`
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
    WHERE t.id = ?
  `).get(id);

  if (!tx) return null;
  const tagMap = tagRepo.findTagsForTransactions([tx.id]);
  return { ...tx, tags: tagMap.get(tx.id) || [] };
}
