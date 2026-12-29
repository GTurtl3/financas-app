// Organizar: 1 ação principal encadeia pipeline; ferramentas em Avançado;
// sem os 4 cartões nem barra sticky de cartões.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const tab = readFileSync('src/components/maintenance/CleanupAutomationTab.vue', 'utf8');
const panel = readFileSync('src/components/maintenance/ExceptionsPanel.vue', 'utf8');
const recommendations = readFileSync('src/components/maintenance/CategoryRecommendations.vue', 'utf8');

describe('organizar ação única', () => {
  it('encadeia regras -> motor -> preview, sem empilhar confirmações', () => {
    expect(tab).toContain('Organizar automaticamente');
    expect(tab).toContain('exceptionsRef.value?.runCalibrated(false)');
    expect(tab).toContain("motor?.status !== 'NEEDS_CONFIRMATION'");
    expect(tab).toContain('exceptionsRef.value?.openBatchReview()');
  });
  it('ferramentas internas só em Avançado, sem cartões/sticky', () => {
    expect(tab).toContain('<details');
    expect(tab).toContain("t('Avançado')");
    expect(tab).not.toContain('compactBar');
    expect(tab).not.toContain('IntersectionObserver');
    expect(panel).toContain('defineExpose({ runCalibrated, openBatchReview, load })');
    expect(panel).not.toContain("@click=\"runCalibrated(false)\"");
  });
  it('Avançado começa fechado e categorias recomendadas explicam o vazio', () => {
    expect(tab).not.toMatch(/<details[^>]*\sopen(?:\s|>)/);
    expect(recommendations).toContain("t('Sem categorias recomendadas por verificar.')");
    expect(recommendations).toContain("t('As já confirmadas ou rejeitadas não voltam. Novas surgem quando houver grupos, entidades ou recorrentes com evidência suficiente.')");
  });
});
