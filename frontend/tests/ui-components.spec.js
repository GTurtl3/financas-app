// Componentes Ui* do design system: variantes, acessibilidade
// (label/erro/foco/teclado) e emissões. Ver docs/design-system.pt.md.
import { describe, it, expect, beforeAll } from 'vitest';
import { mount } from '@vue/test-utils';
import { h, nextTick } from 'vue';
import { initI18n, setLocale } from '../src/i18n/index.js';
import UiButton from '../src/components/ui/UiButton.vue';
import UiInput from '../src/components/ui/UiInput.vue';
import UiSelect from '../src/components/ui/UiSelect.vue';
import UiCheckbox from '../src/components/ui/UiCheckbox.vue';
import UiSegmentedControl from '../src/components/ui/UiSegmentedControl.vue';
import UiModal from '../src/components/ui/UiModal.vue';
import UiDataTable from '../src/components/ui/UiDataTable.vue';
import UiMetricCard from '../src/components/ui/UiMetricCard.vue';
import UiAlert from '../src/components/ui/UiAlert.vue';
import UiBadge from '../src/components/ui/UiBadge.vue';
import UiEmptyState from '../src/components/ui/UiEmptyState.vue';
import UiLoadingState from '../src/components/ui/UiLoadingState.vue';
import UiErrorState from '../src/components/ui/UiErrorState.vue';

beforeAll(async () => { await initI18n(); await setLocale('pt'); });

describe('UiButton', () => {
  it('variante, clique e tipo submit', async () => {
    const w = mount(UiButton, { props: { variant: 'primary', type: 'submit' }, slots: { default: 'Guardar' } });
    const btn = w.get('button');
    expect(btn.classes()).toContain('btn-primary');
    expect(btn.attributes('type')).toBe('submit');
    await btn.trigger('click');
    expect(w.emitted('click')).toHaveLength(1);
  });

  it('loading desativa, marca aria-busy e mostra spinner', () => {
    const w = mount(UiButton, { props: { loading: true }, slots: { default: 'A guardar…' } });
    const btn = w.get('button');
    expect(btn.attributes('disabled')).toBeDefined();
    expect(btn.attributes('aria-busy')).toBe('true');
    expect(w.find('.spinner').exists()).toBe(true);
  });
});

describe('UiInput / UiSelect / UiCheckbox', () => {
  it('UiInput: label ligada, erro acessível e emissão', async () => {
    const w = mount(UiInput, {
      props: { modelValue: '12,50', label: 'Valor (€)', error: 'Valor inválido.' }
    });
    const input = w.get('input');
    const label = w.get('label');
    expect(label.attributes('for')).toBe(input.attributes('id'));
    expect(input.attributes('aria-invalid')).toBe('true');
    expect(input.attributes('aria-describedby')).toBe(`${input.attributes('id')}-error`);
    expect(w.text()).toContain('Valor inválido.');
    await input.setValue('13,00');
    expect(w.emitted('update:modelValue').at(-1)).toEqual(['13,00']);
  });

  it('UiSelect preserva o tipo numérico da opção', async () => {
    const w = mount(UiSelect, {
      props: {
        modelValue: 20, label: 'Por página',
        options: [{ value: 20, label: '20' }, { value: 50, label: '50' }]
      }
    });
    await w.get('select').setValue('50');
    expect(w.emitted('update:modelValue').at(-1)).toEqual([50]);
  });

  it('UiCheckbox: indeterminado e emissão booleana', async () => {
    const w = mount(UiCheckbox, {
      props: { modelValue: false, indeterminate: true, ariaLabel: 'Selecionar todos' }
    });
    await nextTick();
    const input = w.get('input[type="checkbox"]');
    expect(input.element.indeterminate).toBe(true);
    await input.setValue(true);
    expect(w.emitted('update:modelValue').at(-1)).toEqual([true]);
    expect(w.emitted('change').at(-1)[0]).toBe(true);
  });
});

describe('UiSegmentedControl', () => {
  const options = [
    { value: 'ALL', label: 'Todos' },
    { value: 'PERSON', label: 'Pessoas' },
    { value: 'ENTITY', label: 'Entidades' }
  ];

  it('radiogroup com aria-checked e clique', async () => {
    const w = mount(UiSegmentedControl, {
      props: { modelValue: 'ALL', options, ariaLabel: 'Perfis' }
    });
    expect(w.get('[role="radiogroup"]').attributes('aria-label')).toBe('Perfis');
    const radios = w.findAll('[role="radio"]');
    expect(radios.map((r) => r.attributes('aria-checked'))).toEqual(['true', 'false', 'false']);
    await radios[1].trigger('click');
    expect(w.emitted('update:modelValue').at(-1)).toEqual(['PERSON']);
  });

  it('teclado: setas, Home e End movem e selecionam', async () => {
    const w = mount(UiSegmentedControl, { props: { modelValue: 'ALL', options } });
    const group = w.get('[role="radiogroup"]');
    await group.trigger('keydown', { key: 'ArrowRight' });
    expect(w.emitted('update:modelValue').at(-1)).toEqual(['PERSON']);
    await group.trigger('keydown', { key: 'End' });
    expect(w.emitted('update:modelValue').at(-1)).toEqual(['ENTITY']);
    await group.trigger('keydown', { key: 'Home' });
    expect(w.emitted('update:modelValue').at(-1)).toEqual(['ALL']);
  });
});

describe('UiModal', () => {
  it('título, fechar rotulado e emissão close', async () => {
    const w = mount(UiModal, {
      props: { open: true, title: 'Novo Perfil' },
      slots: { default: 'Conteúdo' },
      attachTo: document.body
    });
    expect(w.get('[role="dialog"]').attributes('aria-modal')).toBe('true');
    expect(w.text()).toContain('Novo Perfil');
    await w.get('button[aria-label="Fechar"]').trigger('click');
    expect(w.emitted('close')).toHaveLength(1);
    w.unmount();
  });

  it('busy bloqueia fechar (botão desativado e Escape ignorado)', async () => {
    const w = mount(UiModal, {
      props: { open: true, busy: true, title: 'Registar Acerto' },
      slots: { default: 'Conteúdo' },
      attachTo: document.body
    });
    expect(w.get('button[aria-label="Fechar"]').attributes('disabled')).toBeDefined();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(w.emitted('close')).toBeUndefined();
    w.unmount();
  });

  it('fechado não renderiza diálogo', () => {
    const w = mount(UiModal, { props: { open: false, title: 'X' } });
    expect(w.find('[role="dialog"]').exists()).toBe(false);
  });
});

describe('UiDataTable', () => {
  const columns = [
    { key: 'name', label: 'Nome' },
    { key: 'amount', label: 'Valor', align: 'right' }
  ];
  const rows = [{ id: 1, name: 'Netflix', amount: '-12,99 €' }];

  it('caption, cabeçalhos, células por slot e row-click', async () => {
    const w = mount(UiDataTable, {
      props: { columns, rows, caption: 'Recorrentes' },
      slots: { 'cell-amount': ({ row }) => h('strong', row.amount) }
    });
    expect(w.get('caption').text()).toBe('Recorrentes');
    expect(w.findAll('th').map((th) => th.text())).toEqual(['Nome', 'Valor']);
    expect(w.get('strong').text()).toBe('-12,99 €');
    await w.get('tbody tr').trigger('click');
    expect(w.emitted('row-click')[0][0]).toEqual(rows[0]);
  });

  it('slot empty quando não há linhas', () => {
    const w = mount(UiDataTable, {
      props: { columns, rows: [] },
      slots: { empty: 'Sem registos.' }
    });
    expect(w.text()).toContain('Sem registos.');
  });
});

describe('UiMetricCard e estados', () => {
  it('métrica com âmbito/período no subtítulo e tone', () => {
    const w = mount(UiMetricCard, {
      props: {
        title: 'Saldo mínimo previsto', value: '-10,00 €',
        subtitle: 'em 31/12/2026', tone: 'negative', padded: false, class: 'p-4'
      }
    });
    expect(w.text()).toContain('Saldo mínimo previsto');
    expect(w.text()).toContain('-10,00 €');
    expect(w.text()).toContain('em 31/12/2026');
    expect(w.html()).toContain('text-negative');
    expect(w.classes()).toContain('p-4');
  });

  it('alerta com role por variante e badge por variante', () => {
    expect(mount(UiAlert, { props: { variant: 'error', message: 'Falhou.' } })
      .get('[role="alert"]').text()).toBe('Falhou.');
    expect(mount(UiAlert, { props: { variant: 'success', message: 'Guardado.' } })
      .get('[role="status"]').text()).toBe('Guardado.');
    expect(mount(UiBadge, { props: { variant: 'warning' }, slots: { default: '≥80% do limite' } })
      .classes()).toContain('badge-warning');
  });

  it('vazio, loading e erro com retry', async () => {
    expect(mount(UiEmptyState, { props: { title: 'Sem orçamentos.' } }).text())
      .toContain('Sem orçamentos.');
    expect(mount(UiLoadingState, { props: { label: 'A carregar...' } })
      .get('[role="status"]').text()).toContain('A carregar...');
    const w = mount(UiErrorState, { props: { message: 'Sem ligação.', retryLabel: 'Tentar outra vez' } });
    await w.get('button').trigger('click');
    expect(w.emitted('retry')).toHaveLength(1);
  });
});

import PageHeader from '../src/components/layout/PageHeader.vue';
describe('PageHeader breadcrumb', () => {
  it('mostra Mais › página atual com aria-current', () => {
    const w = mount(PageHeader, {
      props: { title: 'Objetivos', parentLabel: 'Mais', parentTo: '/mais' },
      global: { stubs: { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } }
    });
    expect(w.get('nav').attributes('aria-label')).toBeTruthy();
    expect(w.get('a').attributes('href')).toBe('/mais');
    expect(w.get('[aria-current="page"]').text()).toBe('Objetivos');
    expect(w.get('h1').text()).toBe('Objetivos');
  });
  it('sem pai não mostra breadcrumb', () => {
    const w = mount(PageHeader, { props: { title: 'Início' } });
    expect(w.find('nav').exists()).toBe(false);
  });
});
