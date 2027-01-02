// Fila 1 da triagem: classificar grupo com preview (ADR 006): extraído
// de TriageQueues.vue. Dependências injetadas (run/erro/seleção do painel).
import { ref } from 'vue';
import { useI18n } from '../i18n/index.js';
import { automationService } from '../services/automationService.js';
import { confirmDialog } from '../services/confirmDialog.js';

export function useTriageClassify({ run, errorMessage, groupSel }) {
  const { t } = useI18n();
  const categoryByGroup = ref({});
  const bulkCategoryId = ref('');
  const previewGroup = ref(null);
  const preview = ref(null);
  const previewRule = ref(false);
  const previewLoading = ref(false);

  // --- Fila 1: classificar grupo (preview Afeta X + regra opt-in) ---
  async function openPreview(group) {
    const categoryId = categoryByGroup.value[group.entity_key] || bulkCategoryId.value;
    if (!categoryId) { errorMessage.value = t('Escolhe uma categoria para este grupo.'); return; }
    previewGroup.value = { ...group, category_id: Number(categoryId) };
    previewRule.value = false;
    preview.value = null;
    await refreshPreview();
  }
  async function refreshPreview() {
    previewLoading.value = true;
    try {
      preview.value = await automationService.previewClassifyGroup({
        entity_key: previewGroup.value.entity_key,
        category_id: previewGroup.value.category_id,
        create_rule: previewRule.value
      });
    } catch (error) {
      errorMessage.value = error.message;
      previewGroup.value = null;
    } finally {
      previewLoading.value = false;
    }
  }
  async function togglePreviewRule() {
    previewRule.value = !previewRule.value;
    await refreshPreview();
  }
  async function confirmClassify() {
    const group = previewGroup.value;
    const expected = preview.value?.affects_count;
    previewGroup.value = null;
    await run(async () => {
      const result = await automationService.classifyGroup({
        entity_key: group.entity_key, category_id: group.category_id,
        create_rule: previewRule.value, expected_count: expected
      });
      return { ...result, undo: { kind: 'organization', batchId: result.batch_id } };
    }, (r) => t('{0} movimentos classificados. Podes desfazer.', [r.applied]));
  }
  async function classifySelectedGroups() {
    const chosen = groupSel.selectedItems.value;
    if (!chosen.length || !bulkCategoryId.value) {
      errorMessage.value = t('Seleciona grupos e uma categoria para aplicar em lote.');
      return;
    }
    const affects = chosen.reduce((sum, g) => sum + g.count, 0);
    if (!await confirmDialog(t('Classificar {0} grupos ({1} movimentos) sem criar regras? Podes desfazer o último lote.', [chosen.length, affects]))) return;
    await run(async () => {
      let applied = 0;
      let lastBatch = null;
      const failures = [];
      for (const group of chosen) {
        try {
          const result = await automationService.classifyGroup({
            entity_key: group.entity_key, category_id: Number(bulkCategoryId.value),
            create_rule: false, expected_count: group.count
          });
          applied += result.applied;
          lastBatch = result.batch_id;
        } catch (error) {
          failures.push(`${group.entity_key}: ${error.message}`);
        }
      }
      if (failures.length) errorMessage.value = failures.join(' · ');
      return { applied, undo: lastBatch ? { kind: 'organization', batchId: lastBatch } : null };
    }, (r) => t('{0} movimentos classificados em lote. Podes desfazer.', [r.applied]));
  }

  return {
    categoryByGroup, bulkCategoryId, previewGroup, preview, previewRule,
    previewLoading, openPreview, togglePreviewRule, confirmClassify, classifySelectedGroups
  };
}
