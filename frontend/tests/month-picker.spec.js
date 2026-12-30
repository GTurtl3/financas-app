import { describe, it, expect, vi, beforeAll } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { initI18n, setLocale } from '../src/i18n/index.js';
vi.mock('../src/services/statsService.js', () => ({
  statsService: { getDashboard: vi.fn(async (month) => ({
    quarantine_pending: 0, uncategorized_count: 0, latest_transaction_month: '2026-11',
    recent_transactions: [{ id: 1, description: 'Teste', date: '2026-11-02', account_name: 'Conta', category_name: null, amount: 12300 }],
    total_net_worth: 100, accounts: [],
    current_month: { month: month || '2026-11', income: (month || '2026-11') === '2026-11' ? 12300 : 0, expense: 0, net: (month || '2026-11') === '2026-11' ? 12300 : 0 },
    people_summary: { net_balance: 0, total_owed_to_me: 0, total_i_owe: 0 }
  })) }
}));
import DashboardView from '../src/views/DashboardView.vue';
import { statsService } from '../src/services/statsService.js';
beforeAll(async () => { await initI18n(); await setLocale('pt'); });
describe('seletor de mês do Início', () => {
  it('trocar mês recarrega dados desse mês', async () => {
    const w = mount(DashboardView, { global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } });
    await flushPromises();
    // Sem mês escolhido: backend devolve último mês com dados e o picker mostra-o.
    expect(statsService.getDashboard).toHaveBeenCalledWith(undefined);
    expect(w.text()).toContain('Movimentos recentes');
    const select = w.get('#month-picker');
    expect(select.element.value).toBe('2026-11');
    const values = select.findAll('option').map((o) => o.element.value);
    expect(values).toContain('2026-11');
    await select.setValue('2026-11');
    await flushPromises();
    expect(statsService.getDashboard).toHaveBeenLastCalledWith('2026-11');
    expect(w.text()).toContain('123,00');
  });
});
