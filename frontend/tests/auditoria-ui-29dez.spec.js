// Auditoria browser 29dez: retry sempre visível, blur em montantes reais,
// formulário sem conta inativa/dinheiro por omissão.
import { beforeAll, describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { initI18n, setLocale } from '../src/i18n/index.js';
import UiErrorState from '../src/components/ui/UiErrorState.vue';
import TransactionMobileCard from '../src/components/transactions/TransactionMobileCard.vue';
import TransactionFormModal from '../src/components/transactions/TransactionFormModal.vue';

beforeAll(async () => { await initI18n(); await setLocale('pt'); });

describe('auditoria UI 29dez', () => {
  it('UiErrorState mostra retry mesmo sem retryLabel', async () => {
    const w = mount(UiErrorState, { props: { message: 'Falhou' } });
    const button = w.findAll('button').find((b) => b.text().includes('Tentar outra vez'));
    expect(button).toBeTruthy();
    await button.trigger('click');
    expect(w.emitted('retry')).toHaveLength(1);
  });

  it('montante do cartão móvel tem classe de privacidade', () => {
    const w = mount(TransactionMobileCard, {
      props: {
        tx: { id: 1, description: 'Teste', date: '2026-12-01', account_name: 'Banco', amount: -1234, type: 'EXPENSE', category_id: null, tags: [] },
        categories: []
      }
    });
    expect(w.find('.privacy-sensitive').exists()).toBe(true);
    expect(w.find('.privacy-sensitive').text()).toContain('12,34');
  });

  it('novo movimento não assume Dinheiro inativo', () => {
    const w = mount(TransactionFormModal, {
      props: {
        open: true, transaction: null, categories: [], people: [], tags: [],
        accounts: [
          { id: 1, name: 'Dinheiro', type: 'CASH', is_active: 0 },
          { id: 2, name: 'Banco', type: 'BANK', is_active: 1 }
        ]
      },
      global: { stubs: { Teleport: true } }
    });
    const select = w.findAll('select')[0];
    expect(select.element.value).toBe('2');
    expect(w.text()).toContain('(inativa)');
  });
});
