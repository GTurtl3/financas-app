import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  parseStatsQuery, parseTransactionsQuery, statsQuery, transactionsQuery
} from '../src/utils/queryState.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('P2 estado no URL', () => {
  it('Análise preserva vista, período, conta, modo e drilldown', () => {
    const state = {
      viewMode: 'CUSTOM', selectedYear: 2025, drilldownPeriod: '2025-03',
      filters: { mode: 'CASH_FLOW', startDate: '2025-03-01', endDate: '2025-03-31', accountId: '7' }
    };
    expect(parseStatsQuery(statsQuery(state))).toEqual(state);
    expect(parseStatsQuery({ view: 'BAD', mode: 'BAD', year: 'x', period: 'nope' }).viewMode).toBe('MONTH');
  });

  it('Movimentos preserva filtros, ordenação e página', () => {
    const state = {
      filters: {
        search: 'pay pal', accountId: '2', categoryId: '3', type: 'EXPENSE',
        personId: '4', tagId: '5', startDate: '2025-01-01', endDate: '2025-12-31',
        uncategorized: true, year: ''
      },
      sortBy: 'amount', sortDir: 'asc', limit: 100, offset: 200
    };
    expect(parseTransactionsQuery(transactionsQuery(state))).toEqual(state);
  });
});

describe('P2 navegação intuitiva', () => {
  it('subpáginas de Mais têm breadcrumb e Organizar abre na fila útil', () => {
    for (const file of ['PeopleDebtsView.vue', 'PlanningView.vue']) {
      expect(read(`../src/views/${file}`)).toContain('parent-to="/mais"');
    }
    const maintenance = read('../src/views/MaintenanceView.vue');
    expect(maintenance).toContain("parent-to=\"/mais\"");
    expect(maintenance).toContain('defaultOrganizeTab');
    expect(maintenance).toContain('@click="selectMainTab(\'IMPORT\')"');
    expect(maintenance).toContain('@click="selectMainTab(\'CLEANUP\')"');
  });

  it('mês vazio tem CTA real de importação', () => {
    const dashboard = read('../src/views/DashboardView.vue');
    expect(dashboard).toContain('monthIsEmpty');
    expect(dashboard).toContain('to="/importar"');
  });
});
