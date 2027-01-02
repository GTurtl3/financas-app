// Painel "só exceções" (PR4): fila por impacto, decisão única, circuit
// breaker, real vs. bruto e backtest — serviços mockados.
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { initI18n, setLocale } from '../src/i18n/index.js';

const mocks = vi.hoisted(() => ({
  getExceptions: vi.fn(),
  getAutomationMetrics: vi.fn(),
  getBacktest: vi.fn(),
  getOverview: vi.fn(),
  runCalibrated: vi.fn(),
  batchReview: vi.fn(),
  groupDecision: vi.fn(),
  undoAutomationRun: vi.fn(), groupsBulk: vi.fn(), undoBatch: vi.fn()
}));
vi.mock('../src/services/automationService.js', () => ({
  automationService: {
    getExceptions: mocks.getExceptions,
    getAutomationMetrics: mocks.getAutomationMetrics,
    getBacktest: mocks.getBacktest,
    runCalibrated: mocks.runCalibrated,
    batchReview: mocks.batchReview,
    groupDecision: mocks.groupDecision,
    undoAutomationRun: mocks.undoAutomationRun, groupsBulk: mocks.groupsBulk, undoBatch: mocks.undoBatch
  }
}));
vi.mock('../src/services/statsService.js', () => ({
  statsService: { getOverview: mocks.getOverview }
}));

import ExceptionsPanel from '../src/components/maintenance/ExceptionsPanel.vue';

beforeAll(async () => { await initI18n(); await setLocale('pt'); });

function seedMocks() {
  mocks.getExceptions.mockResolvedValue({
    exceptions: [
      { group_key: 'continente', count: 40, total_cents: 120000, impact_cents: 180000, suggested_category_id: 2, confidence: 92, reasons: ['KNOWN_ENTITY'], decision_rank: 1, cumulative_movements: 40, cumulative_pct: 11.8 },
      { group_key: 'continente express', count: 10, total_cents: 20000, impact_cents: 20000, suggested_category_id: 2, confidence: 88, reasons: [], decision_rank: 2, cumulative_movements: 50, cumulative_pct: 14.7 },
      { group_key: 'OPACO:TRANSFER', count: 300, total_cents: 900000, impact_cents: 1800000, suggested_category_id: null, confidence: 0, reasons: [] }
    ],
    total_groups: 3, next_cursor: null,
    guided: { decisions_remaining: 3, total_movements: 350, impact_cents: 2000000,
      top_5_movements: 350, top_10_movements: 350,
      decisions_to_80_pct: 3, decisions_to_90_pct: 3, decisions_to_100_pct: 3,
      movements_to_80_pct: 350, movements_to_90_pct: 350, movements_to_100_pct: 350 }
  });
  mocks.getAutomationMetrics.mockResolvedValue({
    total_transactions: 5435, uncategorized: 4276, categorized_pct: 21.3, locked: 0, paused_rules: 0, last_run: null
  });
  mocks.getBacktest.mockResolvedValue({
    status: 'INSUFFICIENT_LOCKED_DATA', locked_count: 3,
    dry_run: { uncategorized: 4276, coverage: { opaque: 900 } }
  });
  mocks.getOverview.mockResolvedValue({
    economic_breakdown: {
      gross_income_cents: 27612167, gross_expense_cents: 27528958,
      real_income_cents: 20000000, real_expense_cents: 19916791, net_cents: 83209,
      categorized_expense_pct: 8.7, unconfirmed_cents: 25120313
    }
  });
}

async function mountPanel() {
  seedMocks();
  const w = mount(ExceptionsPanel, {
    props: { categories: [{ id: 2, name: 'Supermercado' }, { id: 3, name: 'Casa & Serviços' }] }
  });
  await flushPromises();
  return w;
}

describe('ExceptionsPanel', () => {
  it('mostra real vs. bruto, backtest cold-start e grupos por impacto', async () => {
    const w = await mountPanel();
    // Métricas técnicas/backtest escondidos e sem pedidos até abrir o detalhe.
    expect(mocks.getAutomationMetrics).not.toHaveBeenCalled();
    expect(mocks.getBacktest).not.toHaveBeenCalled();
    expect(w.text()).not.toContain('Backtest local');
    const details = w.find('details');
    details.element.open = true;
    await details.trigger('toggle');
    await flushPromises();
    const text = w.text();
    expect(text).toContain('Só exceções');
    expect(text).toContain('8,7%');
    expect(text).toContain('4276 em 5435 movimentos');
    expect(text).toContain('Backtest local');
    expect(text).toContain('continente');
    expect(text).toContain('Confiança 92%');
    // Grupo opaco: decisão desativada, nunca às cegas.
    const buttons = w.findAll('button').filter((b) => b.text() === 'Decisão única');
    expect(buttons).toHaveLength(3);
    expect(buttons[0].attributes('disabled')).toBeUndefined();
    expect(buttons[2].attributes('disabled')).toBeDefined();
    expect(text).toContain('Caminho guiado para 100%');
    // Limiares iguais colapsam numa linha honesta, impacto rotulado bruto.
    expect(text).toContain('3 decisão(ões) cobrem 80% e 90% e 100% destes movimentos (350 de 350; faltam 0 movimentos).');
    expect(text).toContain('impacto bruto');
    expect(text).toContain('não é um erro de contas');
    expect(text).toContain('Atalhos: J/K');
  });

  it('decisão única envia grupo, categoria sugerida e expected_count', async () => {
    mocks.groupDecision.mockResolvedValue({ applied: 40 });
    const w = await mountPanel();
    const button = w.findAll('button').filter((b) => b.text() === 'Decisão única')[0];
    await button.trigger('click');
    await flushPromises();
    expect(mocks.groupDecision).toHaveBeenCalledWith({
      group_key: 'continente', category_id: 2, expected_count: 40, create_rule: false
    });
    expect(w.emitted('refresh')).toBeTruthy();
  });

  it('semelhantes têm preview, confirmação em lote e undo', async () => {
    mocks.groupsBulk.mockResolvedValue({ applied_groups: 2, applied_movements: 50, batch_ids: [11, 12] });
    mocks.undoBatch.mockResolvedValue({ undone: 1 });
    const w = await mountPanel();
    await w.findAll('button').find((b) => b.text() === 'Aplicar a semelhantes').trigger('click');
    await flushPromises();
    expect(w.text()).toContain('Preview: 2 grupo(s), 50 movimento(s)');
    await w.findAll('button').find((b) => b.text() === 'Confirmar semelhantes').trigger('click');
    await flushPromises();
    expect(mocks.groupsBulk).toHaveBeenCalledWith({ items: [
      { entity_key: 'continente', category_id: 2, expected_count: 40, create_rule: false },
      { entity_key: 'continente express', category_id: 2, expected_count: 10, create_rule: false }
    ] });
    await w.findAll('button').find((b) => b.text() === 'Desfazer decisão guiada').trigger('click');
    await flushPromises();
    expect(mocks.undoBatch.mock.calls.map((c) => c[0])).toEqual([12, 11]);
  });

  it('circuit breaker pede confirmação antes de aplicar lote grande', async () => {
    mocks.runCalibrated
      .mockResolvedValueOnce({ status: 'NEEDS_CONFIRMATION', eligible: 500, impact_cents: 2000000 })
      .mockResolvedValueOnce({ status: 'APPLIED', applied: 500, run_id: 7 });
    const w = await mountPanel();
    // Motor/lote já não são botões duplicados: a ação única chama o exposto.
    expect(w.findAll('button').some((b) => b.text().includes('motor calibrado'))).toBe(false);
    await w.vm.runCalibrated(false);
    await flushPromises();
    expect(w.text()).toContain('Lote grande: 500 movimentos');
    await w.findAll('button').find((b) => b.text() === 'Confirmar e aplicar').trigger('click');
    await flushPromises();
    expect(mocks.runCalibrated).toHaveBeenLastCalledWith({ confirm: true });
    expect(w.text()).toContain('Última execução: 500');
  });
});
