// Imports
import * as statsRepo from '../repositories/statsRepository.js';
import * as accountRepo from '../repositories/accountRepository.js';
import * as quarantineRepo from '../repositories/quarantineRepository.js';
import * as personRepo from '../repositories/personRepository.js';
import { createHttpError, requireEnum, requireValidDate } from '../utils/validation.js';
import { BASE_CURRENCY, multiCurrencyWarning, normalizeCurrency, totalsByCurrency } from '../utils/currency.js';
import { isUncategorizedTransferLike } from '../utils/transferLike.js';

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
      categoryColor: tx.linked_category_color,
      categoryType: tx.linked_category_type || 'EXPENSE'
    };
  }

  if (mode === 'CASH_FLOW' && tx.type === 'DEBT_SETTLEMENT' && !tx.category_id) {
    return {
      categoryId: 'DEBT_SETTLEMENT',
      categoryName: 'Acertos de Dívida',
      categoryColor: '#6366F1',
      categoryType: 'BOTH'
    };
  }

  return {
    categoryId: tx.category_id ?? null,
    categoryName: tx.category_name || 'Sem Categoria',
    categoryColor: tx.category_color || '#94A3B8',
    categoryType: tx.category_type || null
  };
}

const TRANSFER_HINT = /trf|transfer|revolut|santander|top-?up/i;

// Pares prováveis de transferência interna ainda não ligados: mesmo valor,
// contas diferentes, ±2 dias e pista textual de transferência/banco.
// Excluídos de receitas/despesas (não altera dados; ligar pares continua manual).
export function detectInternalTransferIds(rows) {
  const outgoing = rows.filter((t) => t.amount < 0 && t.type !== 'TRANSFER');
  const incoming = rows.filter((t) => t.amount > 0 && t.type !== 'TRANSFER');
  const byAmount = new Map();
  for (const tx of incoming) {
    if (!byAmount.has(tx.amount)) byAmount.set(tx.amount, []);
    byAmount.get(tx.amount).push(tx);
  }
  const pairs = [];
  for (const out of outgoing) {
    for (const inc of byAmount.get(Math.abs(out.amount)) || []) {
      if (out.account_id === inc.account_id) continue;
      if (normalizeCurrency(out.account_currency) !== normalizeCurrency(inc.account_currency)) continue;
      const days = Math.abs((Date.parse(inc.date) - Date.parse(out.date)) / 86400000);
      if (days > 2) continue;
      if (!TRANSFER_HINT.test(`${out.description || ''} ${inc.description || ''}`)) continue;
      pairs.push({ out, inc, days });
    }
  }
  pairs.sort((a, b) => a.days - b.days);
  const used = new Set();
  let amount = 0;
  let count = 0;
  const amountByCurrency = {};
  for (const { out, inc } of pairs) {
    if (used.has(out.id) || used.has(inc.id)) continue;
    used.add(out.id); used.add(inc.id);
    const currency = normalizeCurrency(out.account_currency);
    amountByCurrency[currency] = (amountByCurrency[currency] || 0) + Math.abs(out.amount);
    if (currency === BASE_CURRENCY) amount += Math.abs(out.amount);
    count += 1;
  }
  return { ids: used, pairs: count, amount, amount_by_currency: amountByCurrency };
}

function eurRows(rows) {
  return rows.filter((tx) => normalizeCurrency(tx.account_currency) === BASE_CURRENCY);
}

function rowsByCurrency(rows) {
  const grouped = {};
  for (const tx of rows) {
    const currency = normalizeCurrency(tx.account_currency);
    grouped[currency] = grouped[currency] || [];
    grouped[currency].push(tx);
  }
  return grouped;
}

function aggregateByCurrency(rows, aggregate) {
  return Object.fromEntries(
    Object.entries(rowsByCurrency(rows)).map(([currency, list]) => [currency, aggregate(list)])
  );
}

function excludeInternalTransfers(rows) {
  const detected = detectInternalTransferIds(rows);
  // TRF sem par NUNCA sai dos totais: é meio de pagamento, não natureza.
  // Excluir só entradas (salários/terceiros) criou balanço falso de -160k.
  // Só pares simétricos detetados/ligados saem; sem par fica sinalizado
  // para revisão (trf_unpaired) mas conta como entrada/despesa.
  const trfUnpaired = rows.filter((t) => !detected.ids.has(t.id) && isUncategorizedTransferLike(t));
  const excludedIds = detected.ids;
  return {
    rows: rows.filter((t) => !excludedIds.has(t.id)),
    internal_transfers_excluded: {
      pairs: detected.pairs, amount: detected.amount,
      amount_by_currency: detected.amount_by_currency, currency: BASE_CURRENCY,
      trf_unpaired: {
        count: trfUnpaired.length,
        amount_in: trfUnpaired.filter((t) => t.amount > 0).reduce((n, t) => n + t.amount, 0),
        amount_out: trfUnpaired.filter((t) => t.amount < 0).reduce((n, t) => n - t.amount, 0)
      }
    }
  };
}

function calculateMovementEffect(tx, mode) {
  if (tx.type === 'TRANSFER') {
    return { incomeEffect: 0, expenseEffect: 0, countsAsExpenseCategory: false, countsAsIncomeCategory: false };
  }
  if (mode === 'CASH_FLOW') {
    const incomeEffect = tx.amount > 0 ? tx.amount : 0;
    const expenseEffect = tx.amount < 0 ? Math.abs(tx.amount) : 0;
    return {
      incomeEffect,
      expenseEffect,
      countsAsExpenseCategory: expenseEffect > 0,
      countsAsIncomeCategory: incomeEffect > 0
    };
  }

  // Modo REAL_COST (padrão) — categorias BOTH entram separadamente em Despesas e Receitas
  if (tx.type === 'INCOME') {
    const incomeEffect = Math.max(0, tx.amount);
    return {
      incomeEffect,
      expenseEffect: 0,
      countsAsExpenseCategory: false,
      countsAsIncomeCategory: incomeEffect > 0
    };
  }

  if (tx.type === 'EXPENSE') {
    if (tx.amount > 0) { // sinal incompatível com o tipo: excluir e sinalizar na auditoria
      return { incomeEffect: 0, expenseEffect: 0, countsAsExpenseCategory: false, countsAsIncomeCategory: false };
    }
    const realExpense = Math.max(0, Math.abs(tx.amount) - tx.owed_to_me_split);
    return {
      incomeEffect: 0,
      expenseEffect: realExpense,
      countsAsExpenseCategory: realExpense > 0,
      countsAsIncomeCategory: false
    };
  }

  if (tx.type === 'REFUND') {
    if (tx.amount < 0) {
      return { incomeEffect: 0, expenseEffect: 0, countsAsExpenseCategory: false, countsAsIncomeCategory: false };
    }
    const refundAmount = tx.amount;
    return {
      incomeEffect: 0,
      expenseEffect: -refundAmount,
      countsAsExpenseCategory: true,
      countsAsIncomeCategory: false
    };
  }

  // DEBT_SETTLEMENT não conta como receita nem despesa no Custo Real
  return {
    incomeEffect: 0,
    expenseEffect: 0,
    countsAsExpenseCategory: false,
    countsAsIncomeCategory: false
  };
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

// Totais separados por moeda da conta: sem câmbio, o total principal é só
// EUR e as outras moedas vão à parte com aviso (nunca somadas como EUR).
function totalsWithCurrency(rows, mode) {
  const byCurrency = {};
  for (const tx of rows) {
    const currency = normalizeCurrency(tx.account_currency);
    byCurrency[currency] = byCurrency[currency] || [];
    byCurrency[currency].push(tx);
  }
  const totalsByCur = Object.fromEntries(
    Object.entries(byCurrency).map(([currency, list]) => [currency, aggregateTotals(list, mode)])
  );
  const mixed = Object.keys(totalsByCur).some((c) => c !== BASE_CURRENCY);
  const headline = mixed
    ? (totalsByCur[BASE_CURRENCY] || { income: 0, expense: 0, net: 0, savings_rate: null })
    : aggregateTotals(rows, mode);
  return {
    ...headline,
    currency: BASE_CURRENCY,
    totals_by_currency: totalsByCur,
    multi_currency_warning: multiCurrencyWarning(
      Object.fromEntries(Object.keys(totalsByCur).map((c) => [c, 0]))
    )
  };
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
        category_type: meta.categoryType,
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

function aggregateIncomeByCategory(rows, mode) {
  const categoryMap = new Map();

  for (const tx of rows) {
    const { incomeEffect, countsAsIncomeCategory } = calculateMovementEffect(tx, mode);
    if (!countsAsIncomeCategory || incomeEffect <= 0) continue;

    const meta = resolveCategoryMetadata(tx, mode);
    const key = meta.categoryId === null ? 'UNCATEGORIZED' : String(meta.categoryId);

    if (!categoryMap.has(key)) {
      categoryMap.set(key, {
        category_id: meta.categoryId,
        category_name: meta.categoryName,
        category_color: meta.categoryColor,
        category_type: meta.categoryType,
        total_amount: 0,
        transaction_count: 0
      });
    }

    const entry = categoryMap.get(key);
    entry.total_amount += incomeEffect;
    entry.transaction_count += 1;
  }

  const sorted = Array.from(categoryMap.values()).sort((a, b) => b.total_amount - a.total_amount);
  const totalIncome = sorted.reduce((acc, item) => acc + item.total_amount, 0);

  return sorted.map((item) => ({
    ...item,
    percentage: totalIncome > 0
      ? Number(((item.total_amount / totalIncome) * 100).toFixed(1))
      : 0
  }));
}

function aggregateByProfile(rows, mode) {
  const profileMap = new Map();

  for (const tx of rows) {
    if (!tx.person_id) continue;
    const { incomeEffect, expenseEffect } = calculateMovementEffect(tx, mode);
    if (incomeEffect === 0 && expenseEffect === 0) continue;

    if (!profileMap.has(tx.person_id)) {
      profileMap.set(tx.person_id, {
        person_id: tx.person_id,
        name: tx.person_name || `Perfil #${tx.person_id}`,
        type: tx.person_type || 'PERSON',
        total_spent: 0,
        total_received: 0,
        net_flow: 0,
        transaction_count: 0
      });
    }

    const entry = profileMap.get(tx.person_id);
    entry.total_spent += expenseEffect;
    entry.total_received += incomeEffect;
    entry.net_flow = entry.total_received - entry.total_spent;
    entry.transaction_count += 1;
  }

  return Array.from(profileMap.values()).sort((a, b) => {
    const volA = Math.abs(a.total_spent) + Math.abs(a.total_received);
    const volB = Math.abs(b.total_spent) + Math.abs(b.total_received);
    return volB - volA;
  });
}

function aggregateByTag(rows, mode) {
  const tagMap = new Map();

  for (const tx of rows) {
    if (!Array.isArray(tx.tags) || tx.tags.length === 0) continue;
    const { incomeEffect, expenseEffect } = calculateMovementEffect(tx, mode);
    if (incomeEffect === 0 && expenseEffect === 0) continue;

    for (const tag of tx.tags) {
      if (!tagMap.has(tag.id)) {
        tagMap.set(tag.id, {
          tag_id: tag.id,
          name: tag.name,
          color: tag.color,
          total_spent: 0,
          total_received: 0,
          transaction_count: 0
        });
      }

      const entry = tagMap.get(tag.id);
      entry.total_spent += expenseEffect;
      entry.total_received += incomeEffect;
      entry.transaction_count += 1;
    }
  }

  return Array.from(tagMap.values()).sort((a, b) => {
    const volA = Math.abs(a.total_spent) + Math.abs(a.total_received);
    const volB = Math.abs(b.total_spent) + Math.abs(b.total_received);
    return volB - volA;
  });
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
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw createHttpError(400, 'O parâmetro "month" deve estar no formato YYYY-MM.');
  }
  return month;
}

// --- Auditoria de cálculos: incluídos/excluídos, anomalias, reconciliação ---
// Não altera dados. Explica porque totais brutos podem parecer errados:
// transferências tipo TRF contam como fluxo, categorias incompatíveis com o
// tipo do movimento, sinais trocados e anos com muito movimento bruto.
function auditStats(allRowsInput, rowsInput, mode, internalExcluded, filtered = false, transferRowsInput = []) {
  // Auditoria principal em EUR; outras moedas contadas à parte com aviso.
  const allRows = eurRows(allRowsInput);
  const rows = eurRows(rowsInput);
  const transferRows = eurRows(transferRowsInput);
  const countsByCurrency = Object.fromEntries(
    Object.entries(rowsByCurrency(allRowsInput)).map(([c, list]) => [c, list.length]));
  const anomalies = [];
  const addAnomaly = (code, count, amount, extra = {}) => {
    if (count > 0) anomalies.push({ code, count, amount, ...extra });
  };
  let categoryMismatch = { count: 0, amount: 0 };
  let signMismatch = { count: 0, amount: 0 };
  let uncategorized = { count: 0, amount: 0 };
  let transferLike = { count: 0, in: 0, out: 0 };
  const large = [];
  const byYear = new Map();
  for (const tx of allRows) {
    const abs = Math.abs(tx.amount);
    if (tx.category_type && tx.category_type !== 'BOTH'
      && ((tx.category_type === 'EXPENSE' && tx.type === 'INCOME')
        || (tx.category_type === 'INCOME' && tx.type === 'EXPENSE'))) {
      categoryMismatch.count += 1; categoryMismatch.amount += abs;
    }
    if ((tx.type === 'INCOME' && tx.amount < 0) || (tx.type === 'EXPENSE' && tx.amount > 0)
      || (tx.type === 'REFUND' && tx.amount < 0)) {
      signMismatch.count += 1; signMismatch.amount += abs;
    }
    if (!tx.category_id && tx.type !== 'TRANSFER') {
      uncategorized.count += 1; uncategorized.amount += abs;
    }
    if (tx.type !== 'TRANSFER' && /\b(TRF|TRANSFERENCIA)\b/i.test(tx.description || '')) {
      transferLike.count += 1;
      if (tx.amount > 0) transferLike.in += tx.amount; else transferLike.out += abs;
    }
    if (abs >= 100000) large.push(tx);
    const year = tx.date.slice(0, 4);
    if (!byYear.has(year)) byYear.set(year, { income: 0, expense: 0 });
    const bucket = byYear.get(year);
    const { incomeEffect, expenseEffect } = calculateMovementEffect(tx, mode);
    bucket.income += incomeEffect; bucket.expense += expenseEffect;
  }
  addAnomaly('CATEGORY_TYPE_MISMATCH', categoryMismatch.count, categoryMismatch.amount);
  addAnomaly('SIGN_TYPE_MISMATCH', signMismatch.count, signMismatch.amount);
  addAnomaly('UNCATEGORIZED', uncategorized.count, uncategorized.amount);
  addAnomaly('TRANSFER_LIKE_GROSS', transferLike.count, transferLike.in + transferLike.out,
    { amount_in: transferLike.in, amount_out: transferLike.out });
  large.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  addAnomaly('LARGE_MOVEMENTS', large.length, large.reduce((n, t) => n + Math.abs(t.amount), 0), {
    max_amount: large.length ? Math.abs(large[0].amount) : 0,
    top: large.slice(0, 5).map((t) => ({ date: t.date, amount: t.amount, description: t.description, type: t.type }))
  });
  for (const [year, bucket] of byYear) {
    const gross = bucket.income + bucket.expense;
    const net = bucket.income - bucket.expense;
    if (gross >= 5000000 && Math.abs(net) / gross < 0.1) {
      anomalies.push({ code: 'GROSS_CHURN_YEAR', year, count: 1, amount: gross, net });
    }
  }

  // Reconciliação: soma dos movimentos vs fluxo (receitas - despesas).
  const movementsSum = allRows.reduce((n, t) => n + t.amount, 0) + transferRows.reduce((n, t) => n + t.amount, 0);
  const totals = aggregateTotals(rows, mode);
  const flowNet = totals.net;
  const components = {};
  const addComponent = (code, value) => { if (value) components[code] = (components[code] || 0) + value; };
  for (const tx of transferRows) addComponent('TRANSFERS', tx.amount);
  const includedIds = new Set(rows.map((t) => t.id));
  for (const tx of allRows) {
    if (!includedIds.has(tx.id)) { addComponent('INTERNAL_TRANSFERS_EXCLUDED', tx.amount); continue; }
    const { incomeEffect, expenseEffect } = calculateMovementEffect(tx, mode);
    const diff = tx.amount - (incomeEffect - expenseEffect);
    if (!diff) continue;
    if (tx.type === 'TRANSFER') addComponent('TRANSFERS', diff);
    else if (tx.type === 'DEBT_SETTLEMENT') addComponent('DEBT_SETTLEMENTS', diff);
    else if (tx.type === 'REFUND') addComponent('REFUNDS', diff);
    else if ((tx.type === 'INCOME' && tx.amount < 0) || (tx.type === 'EXPENSE' && tx.amount > 0)) {
      addComponent('SIGN_TYPE_MISMATCH', diff);
    } else if (tx.type === 'EXPENSE' && tx.owed_to_me_split) addComponent('OWED_SPLIT', diff);
    else addComponent('OTHER', diff);
  }
  const accountsAll = accountRepo.findAllWithBalance();
  const accounts = accountsAll.filter((a) => normalizeCurrency(a.currency) === BASE_CURRENCY);
  const accountsByCurrency = {};
  for (const account of accountsAll) {
    const currency = normalizeCurrency(account.currency);
    accountsByCurrency[currency] = accountsByCurrency[currency]
      || { initial_balance: 0, current_balance: 0, statement_balance: 0, balance_difference: 0 };
    accountsByCurrency[currency].initial_balance += account.initial_balance;
    accountsByCurrency[currency].current_balance += account.computed_balance ?? account.current_balance;
    accountsByCurrency[currency].statement_balance
      += account.statement_balance ?? account.computed_balance ?? account.current_balance;
    accountsByCurrency[currency].balance_difference += account.balance_difference || 0;
  }
  const movementsByCurrency = {};
  for (const tx of [...allRowsInput, ...transferRowsInput]) {
    const currency = normalizeCurrency(tx.account_currency);
    movementsByCurrency[currency] = (movementsByCurrency[currency] || 0) + tx.amount;
  }
  return {
    mode,
    currency: BASE_CURRENCY,
    transactions_by_currency: countsByCurrency,
    multi_currency_warning: multiCurrencyWarning(countsByCurrency),
    included: {
      transactions: rows.length,
      income: totals.income,
      expense: totals.expense,
      net: flowNet
    },
    excluded: {
      internal_transfer_pairs: internalExcluded.pairs,
      internal_transfer_amount: internalExcluded.amount,
      transfers: transferRows.length,
      debt_settlements: mode === 'REAL_COST'
        ? allRows.filter((t) => t.type === 'DEBT_SETTLEMENT').length : 0
    },
    reconciliation: {
      movements_sum: movementsSum,
      flow_net: flowNet,
      difference: movementsSum - flowNet,
      components,
      accounts_initial_balance: accounts.reduce((n, a) => n + a.initial_balance, 0),
      accounts_current_balance: accounts.reduce((n, a) => n + (a.computed_balance ?? a.current_balance), 0),
      accounts_statement_balance: accounts.reduce((n, a) => n + (a.statement_balance ?? a.computed_balance ?? a.current_balance), 0),
      accounts_balance_difference: accounts.reduce((n, a) => n + (a.balance_difference || 0), 0),
      movements_sum_by_currency: movementsByCurrency,
      accounts_by_currency: accountsByCurrency,
      // Sem filtros de data/conta: inicial + movimentos = saldo atual.
      balance_check: filtered ? null : accounts.reduce((n, a) => n + a.initial_balance, 0) + movementsSum
        - accounts.reduce((n, a) => n + (a.computed_balance ?? a.current_balance), 0)
    },
    anomalies
  };
}

// Main Logic
export function getDashboardSummary(query = {}) {
  const month = validateMonthString(query.month);
  const startDate = `${month}-01`;
  const endDate = `${month}-31`;

  const accounts = accountRepo.findAllWithBalance().filter((a) => a.is_active === 1);
  const netWorthByCurrency = totalsByCurrency(
    accounts.map((a) => ({ currency: a.currency, amount_cents: a.current_balance }))
  );
  const totalNetWorth = netWorthByCurrency[BASE_CURRENCY] || 0;

  const monthAll = statsRepo.findTransactionsForStats({ startDate, endDate }, { includeTags: false });
  const { rows: monthRows, internal_transfers_excluded } = excludeInternalTransfers(monthAll);
  const monthTotals = { ...totalsWithCurrency(monthRows, 'REAL_COST'), internal_transfers_excluded };

  const people = personRepo.findAllWithBalances();
  const peopleSummary = summarizePeopleBalances(people);

  return {
    accounts,
    total_net_worth: totalNetWorth,
    net_worth_by_currency: netWorthByCurrency,
    multi_currency_warning: multiCurrencyWarning(netWorthByCurrency),
    current_month: {
      month,
      mode: 'REAL_COST',
      ...monthTotals,
      transaction_count: monthRows.length
    },
    top_categories: aggregateByCategory(eurRows(monthRows), 'REAL_COST').slice(0, 5),
    top_categories_by_currency: aggregateByCurrency(monthRows,
      (list) => aggregateByCategory(list, 'REAL_COST').slice(0, 5)),
    top_profiles: aggregateByProfile(eurRows(monthRows), 'REAL_COST').slice(0, 5),
    top_profiles_by_currency: aggregateByCurrency(monthRows,
      (list) => aggregateByProfile(list, 'REAL_COST').slice(0, 5)),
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

  const allRows = statsRepo.findTransactionsForStats({ startDate, endDate, accountIds });
  const { rows, internal_transfers_excluded } = excludeInternalTransfers(allRows);
  const people = personRepo.findAllWithBalances();

  return {
    filters: { mode, startDate, endDate, accountIds },
    available_years: statsRepo.findAvailableYears(),
    totals: { ...totalsWithCurrency(rows, mode), internal_transfers_excluded },
    by_category: aggregateByCategory(eurRows(rows), mode),
    by_category_by_currency: aggregateByCurrency(rows, (list) => aggregateByCategory(list, mode)),
    income_by_category: aggregateIncomeByCategory(eurRows(rows), mode),
    income_by_category_by_currency: aggregateByCurrency(rows, (list) => aggregateIncomeByCategory(list, mode)),
    by_profile: aggregateByProfile(eurRows(rows), mode),
    by_profile_by_currency: aggregateByCurrency(rows, (list) => aggregateByProfile(list, mode)),
    by_tag: aggregateByTag(eurRows(rows), mode),
    by_tag_by_currency: aggregateByCurrency(rows, (list) => aggregateByTag(list, mode)),
    monthly_evolution: aggregateMonthlyEvolution(eurRows(rows), mode),
    monthly_evolution_by_currency: aggregateByCurrency(rows, (list) => aggregateMonthlyEvolution(list, mode)),
    people_breakdown: people,
    audit: auditStats(allRows, rows, mode, internal_transfers_excluded, Boolean(startDate || endDate || accountIds.length), statsRepo.findTransfersForAudit({ startDate, endDate, accountIds }))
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

  const allRows = statsRepo.findTransactionsForStats({ startDate, endDate, accountIds }, { includeTags: false });
  const { rows, internal_transfers_excluded } = excludeInternalTransfers(allRows);

  return {
    granularity,
    mode,
    year: targetYear,
    available_years: availableYears,
    periods: aggregateByPeriod(eurRows(rows), { granularity, mode, year: targetYear }),
    periods_by_currency: aggregateByCurrency(rows,
      (list) => aggregateByPeriod(list, { granularity, mode, year: targetYear })),
    totals: { ...totalsWithCurrency(rows, mode), internal_transfers_excluded }
  };
}