// Acessibilidade (axe-core, dev-only): páginas principais sem violações
// critical/serious WCAG 2.x A/AA. Limitação conhecida: em jsdom a regra
// color-contrast não é fiável, por isso está desativada aqui — contraste
// continua coberto pelos testes próprios e por verificação em browser real.
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createRouter, createMemoryHistory } from 'vue-router';
import { defineComponent, h } from 'vue';
import axe from 'axe-core';
import { initI18n, setLocale } from '../src/i18n/index.js';

const mocks = vi.hoisted(() => {
  const service = (overrides = {}) => new Proxy(overrides, {
    get: (target, prop) => target[prop] ?? (async () => [])
  });
  const account = { id: 1, name: 'Banco', type: 'BANK', currency: 'EUR', current_balance: 8357, initial_balance: -50000 };
  const category = { id: 2, name: 'Supermercado', type: 'EXPENSE', color: '#16a34a' };
  return {
    account,
    category,
    stats: service({
      getDashboard: async () => ({
        total_net_worth: 8357,
        accounts: [account],
        current_month: { income: 100000, expense: 31643, balance: 68357 },
        quarantine_pending: 1,
        uncategorized_count: 2,
        recent_transactions: [
          { id: 1, date: '2026-01-02', description: 'COMPRA EXEMPLO', amount: -31643, type: 'EXPENSE', category_name: 'Supermercado', account_name: 'Banco' }
        ],
        people_summary: []
      }),
      getOverview: async () => ({
        totals: { income: 100000, expense: 31643, net: 68357, savings_rate: 68.4 },
        audit: {
          included: { transactions: 10 },
          excluded: { internal_transfer_pairs: 0, transfers: 1, debt_settlements: 0 },
          reconciliation: { movements_sum: 58357, flow_net: 68357, difference: -10000, accounts_initial_balance: -50000, accounts_current_balance: 8357 },
          anomalies: []
        },
        monthly_evolution: [
          { month: '2026-01', income: 100000, expense: 31643, balance: 68357 }
        ],
        by_category: [
          { category_id: 2, category_name: 'Supermercado', category_color: '#16a34a', total_amount: 31643, transaction_count: 3, percentage: 100 }
        ],
        people_breakdown: [],
        economic_breakdown: {
          gross_income_cents: 100000, gross_expense_cents: 31643,
          real_income_cents: 100000, real_expense_cents: 31643, net_cents: 68357,
          categorized_expense_pct: 80, unconfirmed_cents: 0
        }
      }),
      getPeriods: async () => ({
        available_years: [2026],
        year: 2026,
        totals: { income: 100000, expense: 31643, net: 68357, savings_rate: 68.4 },
        periods: [
          { period: '2026-01', income: 100000, expense: 31643, net: 68357, savings_rate: 68.4, transaction_count: 10 }
        ]
      })
    }),
    transactions: service({
      getAll: async () => ({
        data: [
          { id: 1, date: '2026-01-02', description: 'COMPRA EXEMPLO', amount: -31643, type: 'EXPENSE', account_id: 1, account_name: 'Banco', category_id: 2, category_name: 'Supermercado', person_id: null, tags: [] },
          { id: 2, date: '2026-01-01', description: 'ENTRADA EXEMPLO', amount: 100000, type: 'INCOME', account_id: 1, account_name: 'Banco', category_id: null, category_name: null, person_id: null, tags: [] }
        ],
        total: 2,
        summary: {
          income: 100000, expense: 31643, net: 68357, count: 2,
          balance_context: { account_id: null, initial_balance: -50000, transfer_net: -10000, statement_adjustment: 0, current_balance: 8357 }
        }
      })
    }),
    accounts: service({ getAll: async () => [account] }),
    categories: service({ getAll: async () => [category] }),
    people: service({ getAll: async () => [{ id: 3, name: 'Pessoa Exemplo', type: 'PERSON' }] }),
    tags: service({ getAll: async () => [{ id: 4, name: 'essencial', color: '#2563eb' }] }),
    rules: service({ getAll: async () => [] }),
    imports: service({
      getQuarantineCount: async () => ({ quarantine: 1, uncategorized: 2, suggestions: 1, total: 4 }),
      getQuarantine: async () => ({ items: [], total: 0 }),
      getRuleSuggestions: async () => []
    }),
    insights: service({
      getInsights: async () => ({ price_rises: [], anomalies: [], person_costs: [] })
    }),
    automation: service({
      getExceptions: async () => ({ exceptions: [], total_groups: 0, next_cursor: null }),
      getAutomationMetrics: async () => ({
        total_transactions: 10, uncategorized: 2, categorized_pct: 80, locked: 0, paused_rules: 0, last_run: null
      }),
      getBacktest: async () => ({ status: 'INSUFFICIENT_LOCKED_DATA', locked_count: 3, dry_run: { uncategorized: 2, coverage: { opaque: 0 } } }),
      getTriage: async () => ({ queues: {
        uncategorized: { count: 0, group_count: 0, impact_cents: 0, groups: [] },
        transfers: { pair_count: 0, unpaired_trf_count: 0, impact_cents: 0, pairs: [], unpaired_trf: [] },
        quarantine_duplicates: { quarantine_pending: 0, duplicate_pairs: 0, impact_cents: 0, duplicates: [] },
        enrichment: { suggestions: [] }
      }, total: 0 }),
      getSuggestions: async () => ({ suggestions: [], total: 0 }),
      getCleanupReport: async () => ({ duplicates: 0, recurring: 0 })
    })
  };
});

vi.mock('../src/services/statsService.js', () => ({ statsService: mocks.stats }));
vi.mock('../src/services/transactionService.js', () => ({ transactionService: mocks.transactions }));
vi.mock('../src/services/accountService.js', () => ({ accountService: mocks.accounts }));
vi.mock('../src/services/categoryService.js', () => ({ categoryService: mocks.categories }));
vi.mock('../src/services/personService.js', () => ({ personService: mocks.people }));
vi.mock('../src/services/tagService.js', () => ({ tagService: mocks.tags }));
vi.mock('../src/services/ruleService.js', () => ({ ruleService: mocks.rules }));
vi.mock('../src/services/importService.js', () => ({ importService: mocks.imports }));
vi.mock('../src/services/insightsService.js', () => ({ insightsService: mocks.insights }));
vi.mock('../src/services/automationService.js', () => ({ automationService: mocks.automation }));

import DashboardView from '../src/views/DashboardView.vue';
import TransactionsView from '../src/views/TransactionsView.vue';
import MaintenanceView from '../src/views/MaintenanceView.vue';
import StatsView from '../src/views/StatsView.vue';
import MoreView from '../src/views/MoreView.vue';

beforeAll(async () => { await initI18n(); await setLocale('pt'); });

const PAGES = [
  ['Início', DashboardView, '/'],
  ['Movimentos', TransactionsView, '/movimentos'],
  ['Organizar', MaintenanceView, '/organizar', { section: 'organize' }],
  ['Análise', StatsView, '/analise'],
  ['Mais', MoreView, '/mais']
];

async function mountPage(component, path, props = {}) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: PAGES.map(([, view, routePath]) => ({ path: routePath, component: view }))
      .concat([{ path: '/:pathMatch(.*)*', component: { template: '<div />' } }])
  });
  await router.push(path);
  await router.isReady();
  const wrapper = mount(
    defineComponent({ render: () => h('main', [h(component, props)]) }),
    { global: { plugins: [router] }, attachTo: document.body }
  );
  await flushPromises();
  // Os separadores de Organizar chegam por import(): esperar antes de analisar.
  await vi.dynamicImportSettled();
  await flushPromises();
  return wrapper;
}

describe('axe-core: páginas principais', () => {
  it.each(PAGES)('%s sem violações critical/serious', async (_name, component, path, props) => {
    document.documentElement.lang = 'pt-PT';
    document.title = 'Finanças';
    const wrapper = await mountPage(component, path, props);
    try {
      const results = await axe.run(wrapper.element, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
        rules: { 'color-contrast': { enabled: false } }
      });
      const blocking = results.violations
        .filter((v) => ['critical', 'serious'].includes(v.impact))
        .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
      expect(blocking).toEqual([]);
    } finally {
      wrapper.unmount();
    }
  });
});
