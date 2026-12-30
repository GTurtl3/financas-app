import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('estrutura simples', () => {
  it('Avançado é lista única visível, sem perder rotas nem duplicar Importar', () => {
    const s = read('../src/views/MoreView.vue');
    expect(s).not.toContain('<details');
    for (const route of ['/estatisticas','/pessoas','/planeamento','/patrimonio','/objetivos','/investimentos','/creditos','/relatorios','/manutencao']) expect(s).toContain(route);
    expect(s).not.toContain("to: '/importar'");
  });
  it('navegação principal tem 4 itens, Análise fora', () => {
    const s = read('../src/modules/registry.js');
    expect(s).not.toContain("label: 'Análise', icon");
    expect(s).toContain("label: 'Avançado'");
  });
  it('Movimentos e Perfis têm menu secundário e uma primária', () => {
    const tx = read('../src/components/transactions/TransactionsActionsHeader.vue');
    const people = read('../src/views/PeopleDebtsView.vue');
    expect(tx).toContain('<UiActionsMenu>');
    expect(tx.match(/variant="primary"/g)).toHaveLength(1);
    expect(people).toContain('<UiActionsMenu>');
  });
  it('Organizar usa nomes simples', () => {
    const s = read('../src/views/MaintenanceView.vue');
    expect(s).toContain("t('Importar')");
    expect(s).toContain("t('Rever')");
    expect(s).toContain("t('Avançado')");
  });
});

describe('estrutura simples fase 2', () => {
  it('Início tem um próximo passo e detalhe recolhido', () => {
    const s = read('../src/views/DashboardView.vue');
    expect(s).toContain('const nextStep');
    expect(s.match(/v-if="nextStep"/g)).toHaveLength(1);
    expect(s).toContain("t('Saldo com pessoas')");
  });
  it('Análise mostra resumo antes do detalhe fechado', () => {
    const s = read('../src/views/StatsView.vue');
    expect(s.indexOf("t('Taxa de Poupança')")).toBeLessThan(s.indexOf("t('Detalhe da análise')"));
    expect(s).not.toContain('<details class="space-y-6" open');
  });
  it('formulários secundários usam progressive disclosure', () => {
    expect(read('../src/views/NetWorthView.vue')).toContain(':open="formOpen"');
    expect(read('../src/views/ReportsView.vue')).toContain("t('Simulador juros compostos / poupança mensal')");
    expect(read('../src/components/transactions/TransactionFormModal.vue')).toContain("t('Mais opções')");
  });
});

describe('release readiness', () => {
  it('tabs Organizar são navegáveis por teclado', () => {
    const s = read('../src/views/MaintenanceView.vue');
    expect(s).toContain('onTabKeydown'); expect(s).toContain('role="tabpanel"'); expect(s).toContain('aria-controls=');
  });
  it('privacidade visível na sidebar e PT sem chunk identidade', () => {
    expect(read('../src/components/layout/AppSidebar.vue')).toContain('<PrivacyToggle on-dark :icon-only="collapsed" />');
    expect(read('../src/i18n/index.js')).toContain('pt: async () => ({ default: {} })');
  });
  it('Movimentos renderiza um só layout', () => {
    const s = read('../src/views/TransactionsView.vue');
    expect(s).toContain('v-if="isMobileLayout"'); expect(s).toContain('<TransactionsTable v-else');
  });
});
