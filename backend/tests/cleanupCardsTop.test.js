// Regressão redesign: ação única no topo; ferramentas internas em Avançado,
// sem cartões do pipeline nem barra sticky sobre conteúdo.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tab = fs.readFileSync(
  new URL('../../frontend/src/components/maintenance/CleanupAutomationTab.vue', import.meta.url),
  'utf8'
);
const template = tab.slice(tab.indexOf('<template>'));

describe('ação única no topo de Limpeza & Automação', () => {
  it('ação principal vem antes de Exceções/Triagem/Sugestões', () => {
    const action = template.indexOf("t('Organizar automaticamente')");
    assert.ok(action > -1);
    for (const list of ['<ExceptionsPanel', '<TriageQueues', '<OrganizationSuggestions']) {
      assert.ok(action < template.indexOf(list), list);
    }
  });

  it('sem cartões/sticky; ferramentas só em Avançado', () => {
    assert.ok(!tab.includes('compactBar'));
    assert.ok(!tab.includes('IntersectionObserver'));
    assert.ok(!template.includes('sticky top-16'));
    const advanced = template.indexOf("t('Avançado')");
    assert.ok(advanced > -1);
    for (const tool of ["t('Aplicar regras explícitas')", "t('Categorizar Backlog por Grupos')",
      "t('Auto-ligar Transferências Internas')", "t('Detetar Perfis nos Movimentos')"]) {
      assert.ok(template.indexOf(tool) > advanced, tool);
    }
    assert.ok(!tab.includes('confirmares acima'));
    assert.ok(tab.includes('confirmares abaixo'));
  });
});
