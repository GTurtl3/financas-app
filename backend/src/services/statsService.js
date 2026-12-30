// Estatísticas: orquestrador fino sobre módulos pequenos.
// - stats/effects.js: semântica de cada movimento por modo.
// - stats/transfers.js: pares internos prováveis excluídos dos totais.
// - stats/aggregates.js: agregações em memória (dashboard/períodos) e
//   formatação das agregações SQL do overview.
// - stats/audit.js: auditoria/reconciliação sem alterar dados.
// Overview usa agregações SQL parametrizadas (statsRepository); linhas em
// memória só para deteção de pares e auditoria. Métricas inalteradas:
// reconciliação antes/depois no PR (hash idêntico em dataset rico).
import * as statsRepo from '../repositories/statsRepository.js';
import * as accountRepo from '../repositories/accountRepository.js';
import * as quarantineRepo from '../repositories/quarantineRepository.js';
import * as personRepo from '../repositories/personRepository.js';
import { createHttpError, requireEnum, requireValidDate } from '../utils/validation.js';
import { BASE_CURRENCY, multiCurrencyWarning, totalsByCurrency } from '../utils/currency.js';
import { excludeInternalTransfers } from './stats/transfers.js';
import {
  aggregateByCategory, aggregateByCurrency, aggregateByPeriod, aggregateByProfile,
  assembleOverviewAggregates, eurRows, summarizePeopleBalances, totalsWithCurrency
} from './stats/aggregates.js';
import { auditStats } from './stats/audit.js';
import { economicBreakdown } from './correspondenceGraphService.js';

export { detectInternalTransferIds } from './stats/transfers.js';

const STATS_MODES = ['REAL_COST', 'CASH_FLOW'];
const GRANULARITIES = ['MONTH', 'YEAR'];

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

function validateMonthString(month) {
  if (!month) return null; // sem mês: último com dados (ou corrente)
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw createHttpError(400, 'O parâmetro "month" deve estar no formato YYYY-MM.');
  }
  return month;
}

export function getDashboardSummary(query = {}) {
  const latestMonth = statsRepo.latestTransactionMonth();
  const month = validateMonthString(query.month)
    || latestMonth
    || new Date().toISOString().slice(0, 7);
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
    latest_transaction_month: latestMonth,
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
  const filters = { startDate, endDate, accountIds };

  const allRows = statsRepo.findTransactionsForStats(filters, { includeTags: false, light: true });
  const { rows, internal_transfers_excluded, excludedIds } = excludeInternalTransfers(allRows);
  const people = personRepo.findAllWithBalances();
  // Agregações pesadas em SQL parametrizado; deteção de pares e auditoria
  // continuam em memória sobre as linhas (semântica idêntica, ver effects.js).
  const aggregates = assembleOverviewAggregates(
    statsRepo.aggregateOverview(filters, mode, excludedIds)
  );

  return {
    filters: { mode, startDate, endDate, accountIds },
    available_years: statsRepo.findAvailableYears(),
    ...aggregates,
    totals: { ...aggregates.totals, internal_transfers_excluded },
    economic_breakdown: economicBreakdown(allRows, statsRepo.findTransactionLinks()),
    people_breakdown: people,
    audit: auditStats(allRows, rows, mode, internal_transfers_excluded, Boolean(startDate || endDate || accountIds.length), statsRepo.findTransfersForAudit(filters))
  };
}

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
