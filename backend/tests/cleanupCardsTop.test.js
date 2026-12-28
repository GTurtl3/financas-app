// Regressão: cartões de ação de Limpeza & Automação no início da tab,
// antes das listas de exceções/triagem/sugestões (pedido do David).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tab = fs.readFileSync(
  new URL('../../frontend/src/components/maintenance/CleanupAutomationTab.vue', import.meta.url),
  'utf8'
);
const template = tab.slice(tab.indexOf('<template>'));

describe('cartões de ação no topo de Limpeza & Automação', () => {
  it('os 4 cartões vêm antes de Exceções/Triagem/Sugestões', () => {
    const cards = template.indexOf("t('Aplicar regras explícitas')");
    assert.ok(cards > -1);
    for (const list of ['<ExceptionsPanel', '<TriageQueues', '<OrganizationSuggestions']) {
      assert.ok(cards < template.indexOf(list), list);
    }
  });

  it('barra sticky compacta mantém-se e textos apontam para baixo', () => {
    assert.match(template, /v-if="compactBar" class="sticky/);
    assert.equal((template.match(/sticky top-16/g) || []).length, 1, 'só barra compacta sticky');
    assert.match(template, /sticky top-16/);
    assert.ok(!tab.includes('confirmares acima'));
    assert.ok(tab.includes('confirmares abaixo'));
  });
});
