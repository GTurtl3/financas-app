// Estado de ecrã no URL: back/refresh/partilha restauram exatamente a
// mesma vista. Valores inválidos caem para defaults seguros.
// Primeiro módulo TypeScript (ADR 009): fronteira pura, sem Vue.

export type StatsViewMode = 'MONTH' | 'YEAR' | 'CUSTOM';
export type StatsMode = 'REAL_COST' | 'CASH_FLOW';
export type TransactionTypeFilter = '' | 'EXPENSE' | 'INCOME' | 'TRANSFER' | 'REFUND' | 'DEBT_SETTLEMENT';
export type TransactionSortBy = 'date' | 'description' | 'account' | 'category' | 'type' | 'amount';
export type SortDir = 'asc' | 'desc';
export type RouteQuery = Record<string, unknown>;

export interface StatsFilters {
  mode: StatsMode;
  startDate: string;
  endDate: string;
  accountId: string;
}

export interface StatsState {
  viewMode: StatsViewMode;
  selectedYear: number;
  drilldownPeriod: string | null;
  filters: StatsFilters;
}

export interface TransactionFilters {
  search: string;
  accountId: string;
  categoryId: string;
  type: TransactionTypeFilter;
  personId: string;
  tagId: string;
  startDate: string;
  endDate: string;
  uncategorized: boolean;
  year: string;
}

export interface TransactionsState {
  filters: TransactionFilters;
  sortBy: TransactionSortBy;
  sortDir: SortDir;
  limit: number;
  offset: number;
}

function clean(query: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(query).filter(([, value]) => value !== '' && value != null));
}
function text(value: unknown): string { return typeof value === 'string' ? value : ''; }
function oneOf<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly unknown[]).includes(value) ? (value as T) : fallback;
}
function date(value: unknown): string { return /^\d{4}-\d{2}-\d{2}$/.test(text(value)) ? text(value) : ''; }
function integer(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

export function statsQuery({ viewMode, selectedYear, drilldownPeriod, filters }: StatsState): Record<string, string> {
  return clean({
    view: viewMode === 'MONTH' ? '' : viewMode,
    year: String(selectedYear),
    period: drilldownPeriod || '',
    mode: filters.mode === 'REAL_COST' ? '' : filters.mode,
    startDate: viewMode === 'CUSTOM' ? filters.startDate : '',
    endDate: viewMode === 'CUSTOM' ? filters.endDate : '',
    accountId: filters.accountId
  });
}

export function parseStatsQuery(query: RouteQuery = {}): StatsState {
  const viewMode = oneOf<StatsViewMode>(query.view, ['MONTH', 'YEAR', 'CUSTOM'], 'MONTH');
  return {
    viewMode,
    selectedYear: integer(query.year, new Date().getFullYear(), 1900, 2100),
    drilldownPeriod: /^\d{4}(-\d{2})?$/.test(text(query.period)) ? text(query.period) : null,
    filters: {
      mode: oneOf<StatsMode>(query.mode, ['REAL_COST', 'CASH_FLOW'], 'REAL_COST'),
      startDate: date(query.startDate),
      endDate: date(query.endDate),
      accountId: text(query.accountId)
    }
  };
}

export function transactionsQuery({ filters, sortBy, sortDir, limit, offset }: TransactionsState): Record<string, string> {
  return clean({
    search: filters.search,
    accountId: filters.accountId,
    categoryId: filters.categoryId,
    type: filters.type,
    personId: filters.personId,
    tagId: filters.tagId,
    startDate: filters.startDate,
    endDate: filters.endDate,
    uncategorized: filters.uncategorized ? 'true' : '',
    year: filters.year ? String(filters.year) : '',
    sortBy: sortBy === 'date' && sortDir === 'desc' ? '' : sortBy,
    sortDir: sortBy === 'date' && sortDir === 'desc' ? '' : sortDir,
    limit: limit === 40 ? '' : String(limit),
    offset: offset ? String(offset) : ''
  });
}

export function parseTransactionsQuery(query: RouteQuery = {}): TransactionsState {
  return {
    filters: {
      search: text(query.search),
      accountId: text(query.accountId),
      categoryId: text(query.categoryId),
      type: oneOf<TransactionTypeFilter>(query.type, ['', 'EXPENSE', 'INCOME', 'TRANSFER', 'REFUND', 'DEBT_SETTLEMENT'], ''),
      personId: text(query.personId),
      tagId: text(query.tagId),
      startDate: date(query.startDate),
      endDate: date(query.endDate),
      uncategorized: query.uncategorized === 'true',
      year: /^\d{4}$/.test(text(query.year)) ? text(query.year) : ''
    },
    sortBy: oneOf<TransactionSortBy>(query.sortBy, ['date', 'description', 'account', 'category', 'type', 'amount'], 'date'),
    sortDir: oneOf<SortDir>(query.sortDir, ['asc', 'desc'], 'desc'),
    limit: oneOf<number>(Number(query.limit), [40, 100, 200], 40),
    offset: integer(query.offset, 0, 0, 1000000)
  };
}

export interface OrganizeBreakdown {
  uncategorized?: number;
  suggestions?: number;
  pending?: number;
}

export function defaultOrganizeTab(breakdown: OrganizeBreakdown | null | undefined): 'CLEANUP' | 'IMPORT' {
  if ((breakdown?.uncategorized || 0) > 0 || (breakdown?.suggestions || 0) > 0) return 'CLEANUP';
  if ((breakdown?.pending || 0) > 0) return 'IMPORT';
  return 'CLEANUP';
}
