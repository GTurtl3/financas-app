// Ações globais desktop vivem na sidebar: nunca flutuam sobre conteúdo/ações.
import { describe, expect, it } from 'vitest';
import layout from '../src/components/layout/AppLayout.vue?raw';
import sidebar from '../src/components/layout/AppSidebar.vue?raw';

describe('AppLayout: ações globais sem overlap', () => {
  it('sem barra sticky flutuante sobre o conteúdo', () => {
    expect(layout).not.toContain('pointer-events-none sticky');
    expect(layout).not.toContain('showCompactTitle ?');
    expect(layout).toContain('@lock="lockNow"');
  });
  it('Privacidade/Bloquear/Ajuda no rodapé da sidebar', () => {
    expect(sidebar).toContain('<PrivacyToggle on-dark :icon-only="collapsed" />');
    expect(sidebar).toContain('<ShortcutHelp :icon-only="collapsed" />');
    expect(sidebar).toContain("emit('lock')");
  });
});
