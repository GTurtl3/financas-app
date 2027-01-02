// P2: privacidade global (máscara real), persistente e reversível num clique.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { initI18n, setLocale } from '../src/i18n/index.js';
import PrivacyToggle from '../src/components/layout/PrivacyToggle.vue';
import { usePrivacyMode } from '../src/composables/usePrivacyMode.ts';

beforeAll(async () => { await initI18n(); await setLocale('pt'); });
let wrapper;
afterEach(() => {
  wrapper?.unmount();
  usePrivacyMode().setPrivacyBlur(false);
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
    expect(localStorage.getItem('financas-privacy-blur')).toBe('1');
    await button.trigger('click');
    expect(button.attributes('aria-pressed')).toBe('false');
    expect(document.documentElement.dataset.privacy).toBeUndefined();
    expect(localStorage.getItem('financas-privacy-blur')).toBe('0');
  });
});
