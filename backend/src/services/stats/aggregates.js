// Agregações em memória (dashboard/períodos, janelas limitadas) e
// formatação das linhas agregadas em SQL do overview. Mesma forma de
// saída nos dois caminhos: reconciliação antes/depois prova-o.
import { BASE_CURRENCY, multiCurrencyWarning, normalizeCurrency } from '../../utils/currency.js';
import { calculateMovementEffect, calculateSavingsRate, resolveCategoryMetadata } from './effects.js';

export function buildEmptyYearMonths(year) {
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

export function aggregateByPeriod(rows, { granularity, mode, year }) {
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

export function eurRows(rows) {
  return rows.filter((tx) => normalizeCurrency(tx.account_currency) === BASE_CURRENCY);
}

export function rowsByCurrency(rows) {
  const grouped = {};
  for (const tx of rows) {
    const currency = normalizeCurrency(tx.account_currency);
    grouped[currency] = grouped[currency] || [];
    grouped[currency].push(tx);
  }
  return grouped;
}

export function aggregateByCurrency(rows, aggregate) {
  return Object.fromEntries(
    Object.entries(rowsByCurrency(rows)).map(([currency, list]) => [currency, aggregate(list)])
  );
}

export function aggregateTotals(rows, mode) {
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

export function totalsWithCurrency(rows, mode) {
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

export function aggregateByCategory(rows, mode) {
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

export function aggregateIncomeByCategory(rows, mode) {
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

export function aggregateByProfile(rows, mode) {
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

export function aggregateByTag(rows, mode) {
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

export function aggregateMonthlyEvolution(rows, mode) {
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

export function summarizePeopleBalances(people) {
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

// --- Formatação das agregações SQL do overview (statsRepository) ---
// As linhas SQL trazem first_key (primeira ocorrência por data/id) para
// desempatar ordenações exatamente como a agregação em memória fazia
// (ordem de inserção + sort estável). Moedas pela primeira ocorrência.
function currencyOrder(totalsRows) {
  return [...totalsRows].sort((a, b) => a.first_key.localeCompare(b.first_key))
    .map((r) => r.currency);
}

function byCurrencyMap(order, rows, shape) {
  const grouped = new Map(order.map((c) => [c, []]));
  for (const row of rows) {
    if (!grouped.has(row.currency)) grouped.set(row.currency, []);
    grouped.get(row.currency).push(row);
  }
  return Object.fromEntries([...grouped.entries()].map(([c, list]) => [c, shape(list)]));
}

function totalsFromSql(totalsRows, order) {
  const byKey = new Map(totalsRows.map((r) => [r.currency, r]));
  const totalsByCur = Object.fromEntries(order.map((currency) => {
    const r = byKey.get(currency);
    return [currency, {
      income: r.income, expense: r.expense, net: r.income - r.expense,
      savings_rate: calculateSavingsRate(r.income, r.expense)
    }];
  }));
  // Headline é sempre EUR (outras moedas à parte, sem conversão).
  const headline = totalsByCur[BASE_CURRENCY]
    || { income: 0, expense: 0, net: 0, savings_rate: null };
  return {
    ...headline,
    currency: BASE_CURRENCY,
    totals_by_currency: totalsByCur,
    multi_currency_warning: multiCurrencyWarning(
      Object.fromEntries(order.map((c) => [c, 0]))
    )
  };
}

const byTotalThenFirst = (a, b) => (b.total_amount - a.total_amount)
  || a.first_key.localeCompare(b.first_key);

function categoriesFromSql(rows, { positiveOnly }) {
  const items = rows
    .filter((r) => !positiveOnly || r.total_amount > 0)
    .sort(byTotalThenFirst)
    .map((r) => ({
      category_id: r.category_id,
      category_name: r.category_name,
      category_color: r.category_color,
      category_type: r.category_type,
      total_amount: r.total_amount,
      transaction_count: r.transaction_count
    }));
  const total = items.reduce((acc, item) => acc + item.total_amount, 0);
  return items.map((item) => ({
    ...item,
    percentage: total > 0 ? Number(((item.total_amount / total) * 100).toFixed(1)) : 0
  }));
}

function profilesFromSql(rows) {
  return rows
    .map((r) => ({
      person_id: r.person_id,
      name: r.name,
      type: r.type,
      total_spent: r.total_spent,
      total_received: r.total_received,
      net_flow: r.total_received - r.total_spent,
      transaction_count: r.transaction_count,
      first_key: r.first_key
    }))
    .sort((a, b) => ((Math.abs(b.total_spent) + Math.abs(b.total_received))
      - (Math.abs(a.total_spent) + Math.abs(a.total_received)))
      || a.first_key.localeCompare(b.first_key))
    .map(({ first_key, ...rest }) => rest);
}

function tagsFromSql(rows) {
  return rows
    .map((r) => ({
      tag_id: r.tag_id,
      name: r.name,
      color: r.color,
      total_spent: r.total_spent,
      total_received: r.total_received,
      transaction_count: r.transaction_count,
      first_key: r.first_key
    }))
    .sort((a, b) => ((Math.abs(b.total_spent) + Math.abs(b.total_received))
      - (Math.abs(a.total_spent) + Math.abs(a.total_received)))
      || a.first_key.localeCompare(b.first_key))
    .map(({ first_key, ...rest }) => rest);
}

function monthlyFromSql(rows) {
  return rows
    .map((r) => ({ month: r.month, income: r.income, expense: r.expense, net: r.income - r.expense }))
    .sort((a, b) => a.month.localeCompare(b.month));
}

// Monta os campos agregados do overview a partir das linhas SQL, com a
// mesma forma/ordem da agregação em memória anterior.
export function assembleOverviewAggregates(sql) {
  const order = currencyOrder(sql.totals);
  const eur = (rows) => rows.filter((r) => r.currency === BASE_CURRENCY);
  const expenseCats = (rows) => categoriesFromSql(rows, { positiveOnly: true });
  const incomeCats = (rows) => categoriesFromSql(rows, { positiveOnly: false });
  return {
    totals: totalsFromSql(sql.totals, order),
    by_category: expenseCats(eur(sql.expenseCategories)),
    by_category_by_currency: byCurrencyMap(order, sql.expenseCategories, expenseCats),
    income_by_category: incomeCats(eur(sql.incomeCategories)),
    income_by_category_by_currency: byCurrencyMap(order, sql.incomeCategories, incomeCats),
    by_profile: profilesFromSql(eur(sql.profiles)),
    by_profile_by_currency: byCurrencyMap(order, sql.profiles, profilesFromSql),
    by_tag: tagsFromSql(eur(sql.tags)),
    by_tag_by_currency: byCurrencyMap(order, sql.tags, tagsFromSql),
    monthly_evolution: monthlyFromSql(eur(sql.monthly)),
    monthly_evolution_by_currency: byCurrencyMap(order, sql.monthly, monthlyFromSql)
  };
}
