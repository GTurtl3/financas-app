// Seleção e aplicação das sugestões de organização (ADR 006): extraído
// de OrganizationSuggestions.vue. Dependências injetadas (estado da lista,
// carregamento e feedback do componente).
import { computed, ref } from 'vue';
import { useI18n } from '../i18n/index.js';
import { automationService } from '../services/automationService.js';
import { undoWithForce } from '../services/undoWithForce.js';
import { confirmDialog } from '../services/confirmDialog.js';

export function useSuggestionSelection({ emit, suggestions, totalSuggestions, selectableSuggestions, status, load }) {
  const { t } = useI18n();
  const applying = ref(false);
  const selected = ref(new Set());
  const selectAllMode = ref(false);
  const excluded = ref(new Set());
  const selectedCount = computed(() => selectAllMode.value ? Math.max(totalSuggestions.value - excluded.value.size, 0) : selected.value.size);
  const lowConfidenceCount = computed(() => Math.max(totalSuggestions.value - selectableSuggestions.value, 0));
  // O botão "aplicar todas as selecionáveis" tem de contar o que realmente
  // aplica: selecionáveis menos as desselecionadas visíveis (confiança ≥ 80%).
  const deselectedSelectableIds = computed(() => suggestions.value.filter((x) => x.confidence >= 0.8 && !isSuggestionSelected(x)).map((x) => x.transaction_id));
  const applyAllCount = computed(() => Math.max(selectableSuggestions.value - deselectedSelectableIds.value.length, 0));
  const isSuggestionSelected = (s) => selectAllMode.value ? !excluded.value.has(s.transaction_id) : selected.value.has(s.transaction_id);
  const learn = ref(false); // opt-in: evitar explosão de regras aprendidas
  const lastBatchId = ref(null);

  function toggle(id, checked) {
    if (selectAllMode.value) {
      const next = new Set(excluded.value);
      if (checked) next.delete(id); else next.add(id);
      excluded.value = next;
      return;
    }
    const next = new Set(selected.value);
    if (checked) next.add(id); else next.delete(id);
    selected.value = next;
  }
  function selectAllSuggestions() {
    selectAllMode.value = true;
    excluded.value = new Set();
    selected.value = new Set(suggestions.value.map((s) => s.transaction_id));
  }
  function selectNoneSuggestions() {
    selectAllMode.value = false;
    excluded.value = new Set();
    selected.value = new Set();
  }
  function selectHighConfidence() {
    selectAllMode.value = false;
    excluded.value = new Set();
    selected.value = new Set(suggestions.value.filter((s) => s.confidence >= 0.8).map((s) => s.transaction_id));
  }

  async function applySelected() {
    if (applying.value) return;
    if (selectAllMode.value) {
      const expected = selectedCount.value;
      if (!expected) return;
      if (lowConfidenceCount.value > 0 && !await confirmDialog(t('Aplicar {0} sugestões, incluindo {1} com confiança abaixo de 80%? Podes desfazer o lote.', [expected, lowConfidenceCount.value]))) return;
      applying.value = true;
      try {
        const result = await automationService.applySuggestions({ apply_all: true, min_confidence: 0, manual_confirmation: true, excluded_ids: [...excluded.value], expected_total: expected, learn: learn.value });
        lastBatchId.value = result.batch_id;
        await load(true);
        status.value = t('{0} sugestões aplicadas. Restam {1}.', [result.applied, totalSuggestions.value]);
        emit('success', status.value); emit('refresh');
      } catch (error) { emit('error', error.message); } finally { applying.value = false; }
      return;
    }
    const items = suggestions.value.filter((s) => selected.value.has(s.transaction_id));
    if (!items.length) return;
    const low = items.filter((s) => s.confidence < 0.8).length;
    if (low > 0 && !await confirmDialog(t('Aplicar {0} sugestões, incluindo {1} com confiança abaixo de 80%? Podes desfazer o lote.', [items.length, low]))) return;
    applying.value = true;
    try {
      const result = await automationService.applySuggestions({ items, learn: learn.value });
      lastBatchId.value = result.batch_id;
      await load(true);
      status.value = t('{0} sugestões aplicadas. Restam {1}.', [result.applied, totalSuggestions.value]);
      emit('success', status.value);
      emit('refresh');
    } catch (error) {
      emit('error', error.message);
    } finally {
      applying.value = false;
    }
  }

  async function applyAll() {
    if (applying.value) return;
    const excluded = deselectedSelectableIds.value;
    const expected = applyAllCount.value;
    if (!expected) return;
    if (!await confirmDialog(t('Aplicar {0} sugestões selecionáveis (confiança ≥ 80%)? Podes desfazer o lote.', [expected]))) return;
    applying.value = true;
    try {
      const result = await automationService.applySuggestions({ apply_all: true, min_confidence: 0.8, excluded_ids: excluded, expected_total: expected, learn: learn.value });
      lastBatchId.value = result.batch_id;
      await load(true);
      status.value = t('{0} sugestões aplicadas. Restam {1}.', [result.applied, totalSuggestions.value]);
      emit('success', status.value); emit('refresh');
    } catch (error) { emit('error', error.message); } finally { applying.value = false; }
  }

  async function undoLast() {
    if (!lastBatchId.value || applying.value) return;
    applying.value = true;
    try {
      await undoWithForce((force) => automationService.undoBatch(lastBatchId.value, force));
      lastBatchId.value = null;
      status.value = t('Ação desfeita.');
      await load(true);
      emit('success', status.value);
      emit('refresh');
    } catch (error) {
      emit('error', error.message);
    } finally { applying.value = false; }
  }

  return {
    applying, selected, selectAllMode, excluded, selectedCount, applyAllCount,
    isSuggestionSelected, learn, lastBatchId, toggle, selectAllSuggestions,
    selectNoneSuggestions, selectHighConfidence, applySelected, applyAll, undoLast
  };
}
