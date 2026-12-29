import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('estrutura simples', () => {
  it('Mais usa grupos fechados, sem perder rotas', () => {
    const s = read('../src/views/MoreView.vue');
    expect(s).toContain('<details v-for="group in groups"');
    expect(s).not.toContain('<details v-for="group in groups" open');
    for (const route of ['/pessoas','/planeamento','/patrimonio','/objetivos','/investimentos','/creditos','/importar','/relatorios','/manutencao']) expect(s).toContain(route);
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
