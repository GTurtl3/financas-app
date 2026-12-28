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
});
