// P2: Tipo determina o sinal; Sentido só quando é ambíguo.
// Perfil pesquisável mesmo com centenas de entradas e data localizada.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { initI18n, setLocale } from '../src/i18n/index.js';
import TransactionFormModal from '../src/components/transactions/TransactionFormModal.vue';

beforeAll(async () => { await initI18n(); await setLocale('pt'); });
let wrapper;
afterEach(() => { wrapper?.unmount(); vi.restoreAllMocks(); });

function mountForm(props = {}) {
  wrapper = mount(TransactionFormModal, {
    props: { open: true, accounts: [{ id: 1, name: 'Conta' }], categories: [], people: [], tags: [], ...props },
    attachTo: document.body
  });
  return wrapper;
}
const field = (label) => wrapper.findAll('input, select')
  .find((el) => el.element.closest('div')?.querySelector('label')?.textContent.includes(label));

async function fillAndSave(type, direction) {
  await field('Tipo').setValue(type);
  if (direction) await field('Sentido').setValue(direction);
  await field('Valor').setValue('12,50');
  await field('Descrição').setValue('Exemplo');
  await wrapper.get('form').trigger('submit');
  return wrapper.emitted('save').at(-1)[0].payload;
}

describe('TransactionFormModal: Tipo/Sentido', () => {
  it('esconde Sentido quando o Tipo fixa o sinal e guarda o sinal certo', async () => {
    mountForm();
    expect(field('Sentido')).toBeUndefined();
    expect((await fillAndSave('EXPENSE')).amount).toBe(-1250);
    expect(field('Sentido')).toBeUndefined();
    expect((await fillAndSave('INCOME')).amount).toBe(1250);
    expect((await fillAndSave('REFUND')).amount).toBe(1250);
  });

  it('mostra Sentido só para Transferência e Acerto Dívida', async () => {
    mountForm();
    await field('Tipo').setValue('TRANSFER');
    expect(field('Sentido')).toBeTruthy();
    expect((await fillAndSave('TRANSFER', 'OUT')).amount).toBe(-1250);
    expect((await fillAndSave('DEBT_SETTLEMENT', 'IN')).amount).toBe(1250);
  });

  it('pesquisa perfil sem perder o selecionado e limita a lista renderizada', async () => {
    const people = Array.from({ length: 338 }, (_, i) => ({ id: i + 1, name: `Perfil ${i + 1}` }));
    people[337].name = 'Zélia Exemplo';
    mountForm({ people });
    const profile = field('Perfil');
    expect(profile.element.options.length).toBeLessThanOrEqual(52);
    await field('Pesquisar perfil').setValue('zelia');
    await field('Perfil').setValue(338);
    expect(field('Perfil').element.value).toBe('338');
    expect(field('Perfil').text()).toContain('Zélia Exemplo');
    await field('Pesquisar perfil').setValue('Perfil 12');
    expect(field('Perfil').text()).toContain('Zélia Exemplo');
    expect(field('Perfil').element.value).toBe('338');
  });

  it('data usa o idioma ativo da app', () => {
    mountForm();
    expect(field('Data').attributes('lang')).toBe('pt-PT');
  });
});
