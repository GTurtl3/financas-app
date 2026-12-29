// Bloquear/Ajuda flutuam só como botões: sem faixa de fundo sobre o conteúdo.
import { describe, expect, it } from 'vitest';
import layout from '../src/components/layout/AppLayout.vue?raw';

describe('AppLayout: ações globais sem faixa', () => {
  it('contentor sticky transparente e sem cliques, botões sólidos clicáveis', () => {
    const bar = layout.match(/class="(pointer-events-none sticky[^"]*)"/);
    expect(bar).toBeTruthy();
    const classes = bar[1];
    expect(classes).toContain('pointer-events-none');
    expect(classes).not.toMatch(/bg-|backdrop-blur/);
    expect(layout).toContain('pointer-events-auto flex min-h-11');
    expect(layout).toContain('pointer-events-auto rounded-lg border border-line-strong bg-surface');
  });

  it('título compacto surge ao fazer scroll, sem duplicar o h1 no topo', () => {
    expect(layout).toContain('@scroll.passive="onMainScroll"');
    expect(layout).toContain('showCompactTitle.value = (mainEl.value?.scrollTop ?? 0) > 72');
    expect(layout).toContain("showCompactTitle ? 'translate-y-0 opacity-100' : '-translate-y-1 opacity-0'");
    expect(layout).toContain('motion-reduce:transition-none');
    // Chip decorativo: o h1 da página continua a ser o título acessível.
    expect(layout).toMatch(/aria-hidden="true"[^>]*\n[^>]*truncate rounded-lg border/);
  });
});
