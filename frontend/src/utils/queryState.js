// Estado de ecrã no URL: back/refresh/partilha restauram exatamente a
// mesma vista. Valores inválidos caem para defaults seguros.

function clean(query) {
  return Object.fromEntries(Object.entries(query).filter(([, value]) => value !== '' && value != null));
}
function text(value) { return typeof value === 'string' ? value : ''; }
function oneOf(value, allowed, fallback) { return allowed.includes(value) ? value : fallback; }
function date(value) { return /^\d{4}-\d{2}-\d{2}$/.test(text(value)) ? value : ''; }
function integer(value, fallback, min, max) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

export function statsQuery({ viewMode, selectedYear, drilldownPeriod, filters }) {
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

export function parseStatsQuery(query = {}) {
  const viewMode = oneOf(query.view, ['MONTH', 'YEAR', 'CUSTOM'], 'MONTH');
  return {
    viewMode,
    selectedYear: integer(query.year, new Date().getFullYear(), 1900, 2100),
    drilldownPeriod: /^\d{4}(-\d{2})?$/.test(text(query.period)) ? query.period : null,
    filters: {
      mode: oneOf(query.mode, ['REAL_COST', 'CASH_FLOW'], 'REAL_COST'),
      startDate: date(query.startDate),
      endDate: date(query.endDate),
      accountId: text(query.accountId)
    }
  };
}

export function transactionsQuery({ filters, sortBy, sortDir, limit, offset }) {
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

export function parseTransactionsQuery(query = {}) {
  return {
    filters: {
      search: text(query.search),
      accountId: text(query.accountId),
      categoryId: text(query.categoryId),
      type: oneOf(query.type, ['', 'EXPENSE', 'INCOME', 'TRANSFER', 'REFUND', 'DEBT_SETTLEMENT'], ''),
      personId: text(query.personId),
      tagId: text(query.tagId),
      startDate: date(query.startDate),
      endDate: date(query.endDate),
      uncategorized: query.uncategorized === 'true',
      year: /^\d{4}$/.test(text(query.year)) ? query.year : ''
    },
    sortBy: oneOf(query.sortBy, ['date', 'description', 'account', 'category', 'type', 'amount'], 'date'),
    sortDir: oneOf(query.sortDir, ['asc', 'desc'], 'desc'),
    limit: oneOf(Number(query.limit), [40, 100, 200], 40),
    offset: integer(query.offset, 0, 0, 1000000)
  };
}

export function defaultOrganizeTab(breakdown) {
  if ((breakdown?.uncategorized || 0) > 0 || (breakdown?.suggestions || 0) > 0) return 'CLEANUP';
  if ((breakdown?.pending || 0) > 0) return 'IMPORT';
  return 'CLEANUP';
}
