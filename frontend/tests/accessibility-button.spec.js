// Botão flutuante de acessibilidade: compacto em repouso, nome acessível
// sempre presente e expansão por hover/foco (classes; o CSS vê-se no browser).
import { afterEach, describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import AccessibilityPanel from '../src/components/layout/AccessibilityPanel.vue';

let wrapper;
afterEach(() => wrapper?.unmount());

const toggle = () => wrapper.get('button[aria-controls="accessibility-panel"]');

describe('AccessibilityPanel: botão compacto', () => {
  it('esconde o nome em repouso e expande em hover e foco por teclado', () => {
    wrapper = mount(AccessibilityPanel);
    const label = toggle().get('span');
    expect(label.text()).toBe('Acessibilidade');
    expect(label.classes()).toEqual(expect.arrayContaining([
      'max-w-0', 'opacity-0',
      'group-hover:max-w-56', 'group-hover:opacity-100',
      'group-focus-visible:max-w-56', 'group-focus-visible:opacity-100'
    ]));
    expect(toggle().classes()).toEqual(expect.arrayContaining(['group', 'h-12', 'min-w-12']));
    expect(toggle().attributes('aria-label')).toBe('Abrir opções de acessibilidade');
  });

  it('abre com um clique/toque e fecha com Escape, devolvendo o foco', async () => {
    wrapper = mount(AccessibilityPanel, { attachTo: document.body });
    await toggle().trigger('click');
    expect(toggle().attributes('aria-expanded')).toBe('true');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await wrapper.vm.$nextTick();
    await wrapper.vm.$nextTick();
    expect(toggle().attributes('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle().element);
  });
});
