// Divisão de bundles: o registo seletivo do Chart.js cobre tudo o que os
// gráficos usam e cada separador carregado a pedido chega mesmo a aparecer.
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createRouter, createMemoryHistory } from 'vue-router';
import { readFileSync } from 'node:fs';
import { h } from 'vue';
import { initI18n, setLocale } from '../src/i18n/index.js';
import { Chart } from '../src/utils/chartSetup.js';
import { asyncTab } from '../src/utils/asyncTab.ts';

// Serviços sem rede: qualquer método devolve uma lista vazia.
const empty = vi.hoisted(() => () => new Proxy({}, { get: () => async () => [] }));
vi.mock('../src/services/accountService.js', () => ({ accountService: empty() }));
vi.mock('../src/services/categoryService.js', () => ({ categoryService: empty() }));
vi.mock('../src/services/ruleService.js', () => ({ ruleService: empty() }));
vi.mock('../src/services/tagService.js', () => ({ tagService: empty() }));
vi.mock('../src/services/personService.js', () => ({ personService: empty() }));
vi.mock('../src/services/importService.js', () => ({ importService: empty() }));
vi.mock('../src/services/automationService.js', () => ({ automationService: empty() }));

import MaintenanceView from '../src/views/MaintenanceView.vue';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

beforeAll(async () => { await initI18n(); await setLocale('pt'); });

describe('registo seletivo do Chart.js', () => {
  it('regista controladores, elementos, escalas e plugins usados', () => {
    for (const id of ['bar', 'line', 'doughnut']) expect(Chart.registry.getController(id)).toBeTruthy();
    for (const id of ['arc', 'bar', 'line', 'point']) expect(Chart.registry.getElement(id)).toBeTruthy();
    for (const id of ['category', 'linear']) expect(Chart.registry.getScale(id)).toBeTruthy();
    for (const id of ['legend', 'tooltip']) expect(Chart.registry.getPlugin(id)).toBeTruthy();
  });

  it('os gráficos não usam tipos fora do registo nem importam chart.js à parte', () => {
    for (const file of ['CategoryDoughnutChart', 'MonthlyEvolutionBarChart', 'PeriodEvolutionChart']) {
      const source = read('../src/components/stats/' + file + '.vue');
      expect(source).not.toContain("from 'chart.js'");
      for (const [, type] of source.matchAll(/\btype: '(\w+)'/g)) expect(['bar', 'line', 'doughnut']).toContain(type);
    }
  });
});

async function mountMaintenance(query, section) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { render: () => null } }]
  });
  await router.push({ path: '/organizar', query });
  const wrapper = mount({ render: () => h(MaintenanceView, { section }) }, { global: { plugins: [router] } });
  await flushPromises();
  await vi.dynamicImportSettled();
  await flushPromises();
  return wrapper;
}

describe('separadores assíncronos', () => {
  it.each([
    ['importar', { tab: 'IMPORT' }, 'organize', 'ImportQuarantineView'],
    ['rever', { tab: 'CLEANUP' }, 'organize', 'CleanupAutomationTab'],
    ['regras', { tab: 'STRUCTURE', structure: 'RULES' }, 'organize', 'RulesSettingsTab'],
    ['tags', { tab: 'STRUCTURE', structure: 'TAGS' }, 'organize', 'TagsSettingsTab'],
    ['categorias', { tab: 'STRUCTURE', structure: 'CATEGORIES' }, 'organize', 'CategoriesSettingsTab'],
    ['contas', { tab: 'STRUCTURE', structure: 'ACCOUNTS' }, 'organize', 'AccountsSettingsTab'],
    ['backup', {}, 'system', 'SystemBackupPanel']
  ])('%s mostra o componente real', async (_name, query, section, component) => {
    const wrapper = await mountMaintenance(query, section);
    expect(wrapper.findComponent({ name: component }).exists()).toBe(true);
    wrapper.unmount();
  });

  it('falha no carregamento mostra erro com opção de recarregar', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const Broken = asyncTab(() => Promise.reject(new Error('chunk em falta')));
    const wrapper = mount({ render: () => h(Broken) }, { global: { config: { errorHandler: () => {} } } });
    await flushPromises();
    expect(wrapper.text()).toContain('Não foi possível carregar esta secção.');
    expect(wrapper.text()).toContain('Recarregar a página');
    wrapper.unmount();
    vi.restoreAllMocks();
  });
});
