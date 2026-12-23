// Seleção em lote: useBatchSelection + UiBatchToolbar/UiBatchList +
// cartão de sugestões de acertos (Pessoas) já migrado para o template.
import { describe, it, expect, beforeAll } from 'vitest';
import { mount } from '@vue/test-utils';
import { ref, h } from 'vue';
import { initI18n, setLocale } from '../src/i18n/index.js';
import { useBatchSelection } from '../src/composables/useBatchSelection.js';
import UiBatchToolbar from '../src/components/ui/UiBatchToolbar.vue';
import UiBatchList from '../src/components/ui/UiBatchList.vue';
import SuggestedMatchesCard from '../src/components/people/SuggestedMatchesCard.vue';

beforeAll(async () => { await initI18n(); await setLocale('pt'); });

describe('useBatchSelection', () => {
  it('todas/nenhuma/limiar/toggle com contagens reais', () => {
    const items = ref([
      { id: 1, score: 0.99 }, { id: 2, score: 0.87 }, { id: 3, score: 0.5 }
    ]);
    const sel = useBatchSelection(items);
    sel.selectWhere((i) => i.score >= 0.85);
    expect(sel.selectedCount.value).toBe(2);
    expect(sel.selectedItems.value.map((i) => i.id)).toEqual([1, 2]);
    sel.toggle(items.value[2], true);
    expect(sel.selectedCount.value).toBe(3);
    sel.toggle(items.value[0], false);
    expect(sel.isSelected(items.value[0])).toBe(false);
    sel.selectAll();
    expect(sel.selectedCount.value).toBe(3);
    sel.selectNone();
    expect(sel.selectedCount.value).toBe(0);
    // Itens removidos da lista deixam de contar (contagem = processados).
    sel.selectAll();
    items.value = items.value.slice(0, 1);
    expect(sel.selectedCount.value).toBe(1);
    sel.clear();
    expect(sel.selectedCount.value).toBe(0);
  });
});

describe('UiBatchToolbar / UiBatchList', () => {
  it('toolbar: contagens, limiares e emissões', async () => {
    const w = mount(UiBatchToolbar, {
      props: {
        total: 10, selectedCount: 3,
        thresholds: [{ value: 85, label: '≥85%', count: 4 }]
      }
    });
    expect(w.text()).toContain('Selecionar todas (10)');
    expect(w.text()).toContain('3 selecionados');
    const buttons = w.findAll('button');
    await buttons[0].trigger('click');
    await buttons[1].trigger('click');
    await buttons[2].trigger('click');
    expect(w.emitted('select-all')).toHaveLength(1);
    expect(w.emitted('select-none')).toHaveLength(1);
    expect(w.emitted('select-threshold')).toEqual([[85]]);
  });

  it('lista: checkbox por linha emite toggle; vazio mostra estado', async () => {
    const items = [{ id: 1, name: 'A' }, { id: 2, name: 'B' }];
    const w = mount(UiBatchList, {
      props: {
        items, keyFn: (i) => i.id, selected: new Set([1]),
        itemLabel: (i) => `Selecionar ${i.name}`
      },
      slots: { item: ({ item }) => h('span', item.name) }
    });
    const boxes = w.findAll('input[type="checkbox"]');
    expect(boxes[0].element.checked).toBe(true);
    await boxes[1].setValue(true);
    expect(w.emitted('toggle')[0][0]).toEqual(items[1]);
    expect(w.emitted('toggle')[0][1]).toBe(true);

    const empty = mount(UiBatchList, {
      props: { items: [], keyFn: (i) => i.id, selected: new Set(), emptyTitle: 'Sem itens.' }
    });
    expect(empty.text()).toContain('Sem itens.');
  });
});

describe('SuggestedMatchesCard (lote em Pessoas)', () => {
  const suggestions = [
    { id: 11, description: 'MB WAY Ana', amount: 1000, date: '2026-12-01', account_name: 'Conta', match_reasons: ['exact_amount'] },
    { id: 12, description: 'MB WAY Bruno', amount: 2000, date: '2026-12-02', account_name: 'Conta', match_reasons: ['same_date'] }
  ];

  it('selecionar todos atualiza contagem e emite ids do lote', async () => {
    const w = mount(SuggestedMatchesCard, { props: { suggestions } });
    const buttons = w.findAll('button');
    const selectAll = buttons.find((b) => b.text().includes('Selecionar Todos'));
    await selectAll.trigger('click');
    const bulk = w.findAll('button').find((b) => b.text().includes('Associar Selecionados (2)'));
    expect(bulk).toBeTruthy();
    await bulk.trigger('click');
    expect(w.emitted('accept-bulk')).toEqual([[[11, 12]]]);
  });

  it('toggle individual e busy bloqueia o lote', async () => {
    const w = mount(SuggestedMatchesCard, { props: { suggestions, busy: false } });
    await w.findAll('input[type="checkbox"]')[0].setValue(true);
    const bulk = w.findAll('button').find((b) => b.text().includes('Associar Selecionados (1)'));
    expect(bulk).toBeTruthy();
    await w.setProps({ busy: true });
    expect(bulk.attributes('disabled')).toBeDefined();
  });
});
