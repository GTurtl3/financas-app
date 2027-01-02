// Defeitos de screenshot (item 2): sidebar cortada, botão flutuante sobre
// conteúdo, dois primários em Organizar, estimativa guiada confusa,
// cartão vazio grande e "selecionar todos" sem confirmação explícita.
import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import UiConfirmModal from '../src/components/ui/UiConfirmModal.vue';
import { readFileSync } from 'node:fs';
import { ref } from 'vue';
import { initI18n, setLocale, t } from '../src/i18n/index.js';
import { guidedThresholdRows } from '../src/utils/guidedEstimate.js';

const read = (p) => readFileSync(p, 'utf8');
const sidebar = read('src/components/layout/AppSidebar.vue');
const layout = read('src/components/layout/AppLayout.vue');
const cleanup = read('src/components/maintenance/CleanupAutomationTab.vue');
const exceptions = read('src/components/maintenance/ExceptionsPanel.vue');
const recommendations = read('src/components/maintenance/CategoryRecommendations.vue');
const groupsModal = read('src/components/transactions/UncategorizedGroupsModal.vue');
const transactionsView = read('src/views/TransactionsView.vue');

const mocks = vi.hoisted(() => ({ bulkUpdate: vi.fn(), bulkDelete: vi.fn(), bulkUndo: vi.fn() }));
vi.mock('../src/services/transactionService.js', () => ({
  transactionService: {
    bulkUpdate: mocks.bulkUpdate, bulkDelete: mocks.bulkDelete, bulkUndo: mocks.bulkUndo
  }
}));
import { useTransactionBulkActions, BULK_CONFIRM_THRESHOLD } from '../src/composables/useTransactionBulkActions.js';

beforeAll(async () => { await initI18n(); await setLocale('pt'); });

describe('sidebar cabe em qualquer altura', () => {
  it('nav faz scroll interno e rodapé nunca é empurrado para fora', () => {
    expect(sidebar).toMatch(/<nav[^>]*class="[^"]*min-h-0[^"]*flex-1[^"]*overflow-y-auto/);
    expect(sidebar).toMatch(/<div class="[^"]*shrink-0[^"]*border-t border-sidebar-line/);
    expect(sidebar).not.toMatch(/<nav[^>]*class="flex-1 space-y-1/);
  });
  it('nomes truncam com reticências e título completo em hover/foco', () => {
    expect(sidebar).toContain(':title="t(item.label)"');
    expect(sidebar).toMatch(/<span v-if="!collapsed" class="[^"]*truncate/);
  });
});

describe('botão de acessibilidade não cobre conteúdo', () => {
  it('conteúdo principal reserva calha direita em desktop', () => {
    expect(layout).toContain('lg:pr-24');
    expect(layout).toContain('sm:pr-20');
    expect(layout).toContain('lg:pb-24');
  });
});

describe('Organizar: uma ação primária por contexto', () => {
  it('só "Organizar automaticamente" é primário; lote seguro é secundário', () => {
    expect(cleanup.match(/variant="primary"/g)).toHaveLength(1);
    expect(exceptions).toMatch(/variant="secondary"[^>]*@click="openBatchReview"/);
    expect(exceptions).not.toMatch(/variant="primary"[^>]*@click="openBatchReview"/);
  });
  it('modal de grupos: aceitar sugestões não compete com aplicar selecionados', () => {
    expect(groupsModal).toMatch(/variant="secondary"[^>]*\n?\s*@click="acceptHighConfidenceSuggestions"/);
  });
  it('categorias recomendadas vazias colapsam sem cartão grande', () => {
    expect(recommendations).toContain('<details');
    expect(recommendations).toContain("t('Sem categorias recomendadas por verificar.')");
  });
});

describe('estimativa guiada honesta', () => {
  it('colapsa limiares com as mesmas decisões (90% e 100%)', () => {
    const rows = guidedThresholdRows({
      total_movements: 1000,
      decisions_to_80_pct: 100, decisions_to_90_pct: 166, decisions_to_100_pct: 166,
      movements_to_80_pct: 810, movements_to_90_pct: 1000, movements_to_100_pct: 1000
    });
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ decisions: 166, pcts: [90, 100], covered: 1000, remaining: 0 });
    expect(rows[0]).toMatchObject({ decisions: 100, pcts: [80], covered: 810, remaining: 190 });
  });
  it('impacto rotulado como bruto, período e âmbito', () => {
    expect(exceptions).toContain('impacto bruto');
    expect(exceptions).toContain('todos os anos');
  });
});

describe('Movimentos: selecionar todos os filtrados é seguro', () => {
  it('botão discreto (ghost), não primário/secundário', () => {
    expect(transactionsView).toMatch(/variant="ghost"[^>]*@click="selectAllFiltered"/);
  });

  function bulkHarness({ allFiltered, count }) {
    mocks.bulkUpdate.mockReset().mockResolvedValue({ batch_id: 1, updatedCount: count });
    const selection = {
      selectedIds: ref(allFiltered ? [] : Array.from({ length: count }, (_, i) => i + 1)),
      allFilteredSelected: ref(allFiltered),
      excludedIds: ref([]),
      selectedCount: ref(count),
      clearSelection: vi.fn()
    };
    return useTransactionBulkActions({
      t, selection,
      buildApiFilters: () => ({ limit: 40, offset: 0, sortBy: 'date', sortDir: 'desc' }),
      runBusy: async (_key, fn) => fn(),
      loadTransactions: vi.fn(async () => {}),
      showTemporaryFeedback: vi.fn(),
      errorMessage: ref('')
    });
  }

  let confirmHost;
  afterEach(() => { confirmHost?.unmount(); confirmHost = null; });

  it('seleção enorme pede confirmação explícita com ação, contagem e âmbito', async () => {
    confirmHost = mount(UiConfirmModal, { attachTo: document.body });
    const bulk = bulkHarness({ allFiltered: true, count: 5000 });
    const pending = bulk.handleBulkCategory(3);
    await nextTick();
    const dialog = document.querySelector('[role="alertdialog"]');
    expect(dialog.textContent).toContain('5000');
    expect(dialog.textContent).toContain('todos os filtrados');
    [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Cancelar').click();
    await pending;
    expect(mocks.bulkUpdate).not.toHaveBeenCalled();
  });

  it('seleção pequena não pede confirmação extra', async () => {
    confirmHost = mount(UiConfirmModal, { attachTo: document.body });
    const bulk = bulkHarness({ allFiltered: false, count: 5 });
    await bulk.handleBulkCategory(3);
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(mocks.bulkUpdate).toHaveBeenCalledTimes(1);
  });

  it('limiar de confirmação é a maior página (200)', () => {
    expect(BULK_CONFIRM_THRESHOLD).toBe(200);
  });
});
