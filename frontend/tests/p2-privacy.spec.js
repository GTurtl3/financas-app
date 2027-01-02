// P2: privacidade global (máscara real), persistente e reversível num clique.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { initI18n, setLocale } from '../src/i18n/index.js';
import PrivacyToggle from '../src/components/layout/PrivacyToggle.vue';
import { usePrivacyMode } from '../src/composables/usePrivacyMode.ts';

beforeAll(async () => { await initI18n(); await setLocale('pt'); });
let wrapper;
afterEach(() => {
  wrapper?.unmount();
  usePrivacyMode().setPrivacyMasked(false);
  localStorage.clear();
});

describe('PrivacyToggle', () => {
  it('alterna aria-pressed, dataset global e persistência local', async () => {
    wrapper = mount(PrivacyToggle, { attachTo: document.body });
    const button = wrapper.get('button');
    expect(button.attributes('aria-pressed')).toBe('false');
    await button.trigger('click');
    expect(button.attributes('aria-pressed')).toBe('true');
    expect(document.documentElement.dataset.privacy).toBe('masked');
    expect(localStorage.getItem('financas-privacy-masked')).toBe('1');
    expect(localStorage.getItem('financas-privacy-blur')).toBeNull();
    await button.trigger('click');
    expect(button.attributes('aria-pressed')).toBe('false');
    expect(document.documentElement.dataset.privacy).toBeUndefined();
    expect(localStorage.getItem('financas-privacy-masked')).toBe('0');
  });

  it('lê a chave antiga financas-privacy-blur e migra ao gravar', async () => {
    localStorage.clear();
    localStorage.setItem('financas-privacy-blur', '1');
    vi.resetModules();
    const fresh = await import('../src/composables/usePrivacyMode.ts');
    expect(fresh.usePrivacyMode().privacyMasked.value).toBe(true);
    fresh.usePrivacyMode().setPrivacyMasked(false);
    expect(localStorage.getItem('financas-privacy-masked')).toBe('0');
    expect(localStorage.getItem('financas-privacy-blur')).toBeNull();
  });
});
