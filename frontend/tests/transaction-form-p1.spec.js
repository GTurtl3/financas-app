// Auditoria P1: formulário Novo movimento (validação/aria/draft),
// painel de acessibilidade dentro do viewport e loading sem zeros.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { initI18n, setLocale } from '../src/i18n/index.js';
import TransactionFormModal from '../src/components/transactions/TransactionFormModal.vue';
import AccessibilityPanel from '../src/components/layout/AccessibilityPanel.vue';
import UiConfirmModal from '../src/components/ui/UiConfirmModal.vue';
import { nextTick } from 'vue';

beforeAll(async () => { await initI18n(); await setLocale('pt'); });
let wrapper; let confirmHost;
afterEach(() => { wrapper?.unmount(); confirmHost?.unmount(); confirmHost = null; vi.restoreAllMocks(); });

function mountForm(props = {}) {
  wrapper = mount(TransactionFormModal, {
    props: { open: true, accounts: [{ id: 1, name: 'Conta' }], categories: [], people: [], tags: [], ...props },
    attachTo: document.body
  });
  return wrapper;
}
const field = (label) => wrapper.findAll('input, select')
  .find((el) => el.element.closest('div')?.querySelector('label')?.textContent.includes(label));

describe('TransactionFormModal: validação acessível', () => {
  it('marca obrigatórios e mostra erros por campo sem emitir save', async () => {
    mountForm();
    const amount = field('Valor');
    expect(amount.attributes('aria-required')).toBe('true');
    expect(wrapper.text()).toContain('Valor (€) *');
    await wrapper.get('form').trigger('submit');
    expect(wrapper.emitted('save')).toBeUndefined();
    expect(field('Valor').attributes('aria-invalid')).toBe('true');
    expect(field('Descrição').attributes('aria-invalid')).toBe('true');
    expect(wrapper.text()).toContain('Indica um valor positivo');
    expect(wrapper.text()).toContain('Indica uma descrição.');
    expect(document.activeElement).toBe(field('Valor').element);
  });

  it('Escape/Cancelar com draft pede confirmação; sem alterações fecha direto', async () => {
    confirmHost = mount(UiConfirmModal, { attachTo: document.body });
    mountForm();
    await field('Descrição').setValue('Café');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await nextTick();
    const dialog = document.querySelector('[role="alertdialog"]');
    expect(dialog.textContent).toContain('Descartar as alterações por guardar?');
    [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Cancelar').click();
    await nextTick();
    expect(wrapper.emitted('close')).toBeUndefined();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await nextTick();
    [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Confirmar').click();
    await nextTick();
    expect(wrapper.emitted('close')).toHaveLength(1);
  });

  it('sem draft fecha sem confirmar', async () => {
    confirmHost = mount(UiConfirmModal, { attachTo: document.body });
    mountForm();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await nextTick();
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(wrapper.emitted('close')).toHaveLength(1);
  });
});

describe('AccessibilityPanel: viewport', () => {
  it('painel limitado à largura/altura visível com safe-area', async () => {
    wrapper = mount(AccessibilityPanel, { attachTo: document.body });
    await wrapper.get('button[aria-controls="accessibility-panel"]').trigger('click');
    const panel = wrapper.get('#accessibility-panel');
    expect(panel.classes().join(' ')).toContain('max-w-[calc(100vw-2rem)]');
    expect(panel.classes().join(' ')).toContain('max-h-[calc(100dvh-10rem-env(safe-area-inset-bottom))]');
    expect(panel.classes()).toContain('overscroll-contain');
  });
});
