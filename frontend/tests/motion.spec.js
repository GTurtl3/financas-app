// Motion premium: barra só transform (scaleX), número animado respeita
// prefers-reduced-motion, tokens centralizados em style.css.
import { describe, it, expect, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick, ref } from 'vue';
import { readFileSync } from 'node:fs';
import UiProgressBar from '../src/components/ui/UiProgressBar.vue';
import { useAnimatedNumber } from '../src/composables/useAnimatedNumber.js';

describe('motion premium', () => {
  it('UiProgressBar usa scaleX com clamp e aria', () => {
    const w = mount(UiProgressBar, { props: { value: 46.5, label: 'Organizado' } });
    expect(w.attributes('aria-valuenow')).toBe('47');
    expect(w.find('.progress-fill').attributes('style')).toContain('scaleX(0.465)');
    const over = mount(UiProgressBar, { props: { value: 140 } });
    expect(over.find('.progress-fill').attributes('style')).toContain('scaleX(1)');
  });

  it('useAnimatedNumber salta para o final com reduced-motion', async () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    const target = ref(10);
    const shown = useAnimatedNumber(target);
    target.value = 46.5;
    await nextTick();
    expect(shown.value).toBe(46.5);
  });

  it('tokens de motion e reduced-motion vivem em style.css', () => {
    const css = readFileSync('src/style.css', 'utf8');
    for (const token of ['--motion-base: 220ms', '--ease-enter:', '--motion-shift-sm: 6px']) {
      expect(css).toContain(token);
    }
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('.progress-fill');
  });
});
