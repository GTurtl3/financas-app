import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { mount } from '@vue/test-utils';
import { createRouter, createMemoryHistory } from 'vue-router';
import { initI18n, setLocale } from '../src/i18n/index.js';
import AppSidebar from '../src/components/layout/AppSidebar.vue';

beforeAll(async () => { await initI18n(); await setLocale('pt'); });
beforeEach(() => localStorage.clear());

async function mountSidebar() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div/>' } }, { path: '/movimentos', component: { template: '<div/>' } }] });
  await router.push('/movimentos'); await router.isReady();
  return mount(AppSidebar, { props: { organizeCount: 3 }, global: { plugins: [router] } });
}

describe('AppSidebar recolhível', () => {
  it('recolhe para ícones, guarda preferência e mantém aria/tooltips', async () => {
    const w = await mountSidebar();
    expect(w.get('aside').classes()).toContain('w-64');
    expect(w.find('a[href="/"]').text()).toContain('FinançasApp');
    await w.get('button[aria-label="Recolher menu lateral"]').trigger('click');
    expect(w.get('aside').classes()).toContain('w-[4.5rem]');
    expect(localStorage.getItem('financas-sidebar-collapsed')).toBe('1');
    expect(w.get('button[aria-label="Expandir menu lateral"]').attributes('aria-expanded')).toBe('false');
    expect(w.findAll('nav a').every((a) => a.attributes('aria-label') && a.attributes('title'))).toBe(true);
    expect(w.get('a[href="/"]').attributes('aria-label')).toBe('Início');
  });
  it('restaura preferência guardada', async () => {
    localStorage.setItem('financas-sidebar-collapsed', '1');
    const w = await mountSidebar();
    expect(w.get('aside').attributes('data-collapsed')).toBe('true');
  });
});
