// Auditoria de cálculos: incluídos/excluídos, anomalias, reconciliação.
// Não altera dados. Explica porque totais brutos podem parecer errados.
import * as accountRepo from '../../repositories/accountRepository.js';
import { BASE_CURRENCY, multiCurrencyWarning, normalizeCurrency } from '../../utils/currency.js';
import { aggregateTotals, eurRows } from './aggregates.js';
import { calculateMovementEffect } from './effects.js';

export function auditStats(allRowsInput, rowsInput, mode, internalExcluded, filtered = false, transferRowsInput = []) {
  // Auditoria principal em EUR; outras moedas contadas à parte com aviso.
  const allRows = eurRows(allRowsInput);
  const rows = eurRows(rowsInput);
  const transferRows = eurRows(transferRowsInput);
  // Contagem direta (sem construir arrays por moeda só para o length);
  // ordem de inserção = primeira ocorrência, como rowsByCurrency.
  const countsByCurrency = {};
  for (const tx of allRowsInput) {
    const currency = normalizeCurrency(tx.account_currency);
    countsByCurrency[currency] = (countsByCurrency[currency] || 0) + 1;
  }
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
