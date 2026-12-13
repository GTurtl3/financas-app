// Imports
import * as statsRepo from '../repositories/statsRepository.js';
import * as accountRepo from '../repositories/accountRepository.js';
import * as quarantineRepo from '../repositories/quarantineRepository.js';
import * as personRepo from '../repositories/personRepository.js';
import { createHttpError, requireEnum, requireValidDate } from '../utils/validation.js';

// Variables
const STATS_MODES = ['REAL_COST', 'CASH_FLOW'];
const GRANULARITIES = ['MONTH', 'YEAR'];

// Helper Methods
function calculateSavingsRate(income, expense) {
  if (income <= 0) return null;
  return Number((((income - expense) / income) * 100).toFixed(1));
}

function buildEmptyYearMonths(year) {
  const map = new Map();
  for (let m = 1; m <= 12; m++) {
    const period = `${year}-${String(m).padStart(2, '0')}`;
    map.set(period, {
      period,
      income: 0,
      expense: 0,
      net: 0,
      savings_rate: null,
      transaction_count: 0
    });
  }
  return map;
}

function aggregateByPeriod(rows, { granularity, mode, year }) {
  const bucketMap = granularity === 'MONTH' ? buildEmptyYearMonths(year) : new Map();

  for (const tx of rows) {
    const periodKey = granularity === 'MONTH' ? tx.date.slice(0, 7) : tx.date.slice(0, 4);
    const { incomeEffect, expenseEffect } = calculateMovementEffect(tx, mode);
    const countsInMode = mode === 'CASH_FLOW' || tx.type !== 'DEBT_SETTLEMENT';

    if (!countsInMode && incomeEffect === 0 && expenseEffect === 0) continue;

    if (!bucketMap.has(periodKey)) {
      bucketMap.set(periodKey, {
        period: periodKey,
        income: 0,
        expense: 0,
        net: 0,
        savings_rate: null,
        transaction_count: 0
      });
    }

    const bucket = bucketMap.get(periodKey);
    bucket.income += incomeEffect;
    bucket.expense += expenseEffect;
    bucket.net = bucket.income - bucket.expense;
    bucket.savings_rate = calculateSavingsRate(bucket.income, bucket.expense);
    if (countsInMode) bucket.transaction_count += 1;
  }

  return Array.from(bucketMap.values()).sort((a, b) => a.period.localeCompare(b.period));
}

function parseAccountIdsFilter(query) {
  if (query.accountIds) {
    return String(query.accountIds)
      .split(',')
      .map((id) => Number(id.trim()))
      .filter((id) => Number.isInteger(id) && id > 0);
  }
  if (query.accountId) {
    const id = Number(query.accountId);
    return Number.isInteger(id) && id > 0 ? [id] : [];
  }
  return [];
}

function resolveCategoryMetadata(tx, mode) {
  if (tx.type === 'REFUND' && !tx.category_id && tx.linked_category_id) {
    return {
      categoryId: tx.linked_category_id,
      categoryName: tx.linked_category_name,
      categoryColor: tx.linked_category_color
    };
  }

  if (mode === 'CASH_FLOW' && tx.type === 'DEBT_SETTLEMENT' && !tx.category_id) {
    return {
      categoryId: 'DEBT_SETTLEMENT',
      categoryName: 'Acertos de Dívida',
      categoryColor: '#6366F1'
    };
  }

  return {
    categoryId: tx.category_id ?? null,
    categoryName: tx.category_name || 'Sem Categoria',
    categoryColor: tx.category_color || '#94A3B8'
  };
}

function calculateMovementEffect(tx, mode) {
  if (mode === 'CASH_FLOW') {
    const incomeEffect = tx.amount > 0 ? tx.amount : 0;
    const expenseEffect = tx.amount < 0 ? Math.abs(tx.amount) : 0;
    return { incomeEffect, expenseEffect, countsAsExpenseCategory: expenseEffect > 0 };
  }

  // Modo REAL_COST (padrão)
  if (tx.type === 'INCOME') {
    return { incomeEffect: Math.max(0, tx.amount), expenseEffect: 0, countsAsExpenseCategory: false };
  }

  if (tx.type === 'EXPENSE') {
    const realExpense = Math.max(0, Math.abs(tx.amount) - tx.owed_to_me_split);
    return { incomeEffect: 0, expenseEffect: realExpense, countsAsExpenseCategory: realExpense > 0 };
  }

  if (tx.type === 'REFUND') {
    const refundAmount = Math.abs(tx.amount);
    return { incomeEffect: 0, expenseEffect: -refundAmount, countsAsExpenseCategory: true };
  }

  // DEBT_SETTLEMENT não conta como receita nem despesa no Custo Real
  return { incomeEffect: 0, expenseEffect: 0, countsAsExpenseCategory: false };
}

function aggregateTotals(rows, mode) {
  let income = 0;
  let expense = 0;

  for (const tx of rows) {
    const { incomeEffect, expenseEffect } = calculateMovementEffect(tx, mode);
    income += incomeEffect;
    expense += expenseEffect;
  }

  const net = income - expense;
  const savingsRate = income > 0 ? Number((((income - expense) / income) * 100).toFixed(1)) : null;

  return { income, expense, net, savings_rate: savingsRate };
}

function aggregateByCategory(rows, mode) {
  const categoryMap = new Map();

  for (const tx of rows) {
    const { expenseEffect, countsAsExpenseCategory } = calculateMovementEffect(tx, mode);
    if (!countsAsExpenseCategory) continue;

    const meta = resolveCategoryMetadata(tx, mode);
    const key = meta.categoryId === null ? 'UNCATEGORIZED' : String(meta.categoryId);

    if (!categoryMap.has(key)) {
      categoryMap.set(key, {
        category_id: meta.categoryId,
        category_name: meta.categoryName,
        category_color: meta.categoryColor,
        total_amount: 0,
        transaction_count: 0
      });
    }

    const entry = categoryMap.get(key);
    entry.total_amount += expenseEffect;
    entry.transaction_count += 1;
  }

  const positiveCategories = Array.from(categoryMap.values())
    .filter((item) => item.total_amount > 0)
    .sort((a, b) => b.total_amount - a.total_amount);

  const totalPositiveExpense = positiveCategories.reduce((acc, item) => acc + item.total_amount, 0);

  return positiveCategories.map((item) => ({
    ...item,
    percentage: totalPositiveExpense > 0
      ? Number(((item.total_amount / totalPositiveExpense) * 100).toFixed(1))
      : 0
  }));
}

function aggregateMonthlyEvolution(rows, mode) {
  const monthMap = new Map();

  for (const tx of rows) {
    const month = tx.date.slice(0, 7);
    const { incomeEffect, expenseEffect } = calculateMovementEffect(tx, mode);

    if (incomeEffect === 0 && expenseEffect === 0) continue;

    if (!monthMap.has(month)) {
      monthMap.set(month, { month, income: 0, expense: 0, net: 0 });
    }

    const bucket = monthMap.get(month);
    bucket.income += incomeEffect;
    bucket.expense += expenseEffect;
    bucket.net = bucket.income - bucket.expense;
  }

  return Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month));
}

function summarizePeopleBalances(people) {
  let totalOwedToMe = 0;
  let totalIOwe = 0;
  let activeCount = 0;

  for (const person of people) {
    if (person.net_balance > 0) {
      totalOwedToMe += person.net_balance;
      activeCount += 1;
    } else if (person.net_balance < 0) {
      totalIOwe += Math.abs(person.net_balance);
      activeCount += 1;
    }
  }

  return {
    total_owed_to_me: totalOwedToMe,
    total_i_owe: totalIOwe,
    net_balance: totalOwedToMe - totalIOwe,
    active_people_count: activeCount
  };
}

function validateMonthString(month) {
  if (!month) {
    return new Date().toISOString().slice(0, 7);
  }
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw createHttpError(400, 'O parâmetro "month" deve estar no formato YYYY-MM.');
  }
  return month;
}

// Main Logic
export function getDashboardSummary(query = {}) {
  const month = validateMonthString(query.month);
  const startDate = `${month}-01`;
  const endDate = `${month}-31`;

  const accounts = accountRepo.findAllWithBalance().filter((a) => a.is_active === 1);
  const totalNetWorth = accounts.reduce((acc, a) => acc + a.current_balance, 0);

  const monthRows = statsRepo.findTransactionsForStats({ startDate, endDate });
  const monthTotals = aggregateTotals(monthRows, 'REAL_COST');

  const people = personRepo.findAllWithBalances();
  const peopleSummary = summarizePeopleBalances(people);

  return {
    accounts,
    total_net_worth: totalNetWorth,
    current_month: {
      month,
      mode: 'REAL_COST',
      ...monthTotals,
      transaction_count: monthRows.length
    },
    quarantine_pending: quarantineRepo.countPending(),
    uncategorized_count: statsRepo.countUncategorizedTransactions(),
    people_summary: peopleSummary,
    recent_transactions: statsRepo.findRecentTransactions(8)
  };
}

export function getStatsOverview(query = {}) {
  const mode = query.mode ? requireEnum(query.mode, STATS_MODES, 'mode') : 'REAL_COST';
  const startDate = query.startDate ? requireValidDate(query.startDate, 'startDate') : null;
  const endDate = query.endDate ? requireValidDate(query.endDate, 'endDate') : null;
  const accountIds = parseAccountIdsFilter(query);

  const rows = statsRepo.findTransactionsForStats({ startDate, endDate, accountIds });
  const people = personRepo.findAllWithBalances();

  return {
    filters: { mode, startDate, endDate, accountIds },
    available_years: statsRepo.findAvailableYears(),
    totals: aggregateTotals(rows, mode),
    by_category: aggregateByCategory(rows, mode),
    monthly_evolution: aggregateMonthlyEvolution(rows, mode),
    people_breakdown: people
  };
}

// Main Logic
export function getPeriodsStats(query = {}) {
  const granularity = query.granularity ? requireEnum(query.granularity, GRANULARITIES, 'granularity') : 'MONTH';
  const mode = query.mode ? requireEnum(query.mode, STATS_MODES, 'mode') : 'REAL_COST';
  const accountIds = parseAccountIdsFilter(query);
  const availableYears = statsRepo.findAvailableYears();

  const fallbackYear = availableYears[0] ?? new Date().getFullYear();
  let targetYear = null;
  let startDate = null;
  let endDate = null;

  if (granularity === 'MONTH') {
    targetYear = query.year ? Number(query.year) : fallbackYear;
    if (!Number.isInteger(targetYear) || targetYear < 1900 || targetYear > 2100) {
      throw createHttpError(400, 'O parâmetro "year" deve ser um ano válido (ex.: 2026).');
    }
    startDate = `${targetYear}-01-01`;
    endDate = `${targetYear}-12-31`;
  }

  const rows = statsRepo.findTransactionsForStats({ startDate, endDate, accountIds });

  return {
    granularity,
    mode,
    year: targetYear,
    available_years: availableYears,
    periods: aggregateByPeriod(rows, { granularity, mode, year: targetYear }),
    totals: aggregateTotals(rows, mode)
  };
}