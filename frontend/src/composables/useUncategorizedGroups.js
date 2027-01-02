// Lógica do backlog por entidade (modal Categorizar por Grupos):
// carregar grupos sem categoria, aplicar categoria por grupo ou em lote
// (regra/entidade opt-in), criar categoria nova para o lote.
// Falhas do lote ficam selecionadas e reportadas; sucesso emite onApplied.
import { computed, ref } from 'vue';
import { useI18n } from '../i18n/index.js';
import { categoryService } from '../services/categoryService.js';
import { personService } from '../services/personService.js';
import { ruleService } from '../services/ruleService.js';
import { transactionService } from '../services/transactionService.js';
import { automationService } from '../services/automationService.js';
import { useBatchSelection } from './useBatchSelection.js';
import { useSortable } from './useSortable.js';
import { isPrivacyMasked, PRIVACY_MASK } from './usePrivacyMode.ts';
import { confirmDialog } from '../services/confirmDialog.js';

function toEntityTitleCase(text) {
  return String(text || '')
    .toLowerCase()
    .split(' ')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

// Canais/contrapartes não são categorias: nunca entram em lote automático.
const CHANNEL_KEYS = ['PAYPAL', 'REVOLUT', 'CPR', 'MBWAY', 'MB WAY', 'CURVE', 'MOEY', 'WISE', 'BUNQ'];
export function isChannelKey(entityKey) {
  const key = String(entityKey || '').toUpperCase();
  return CHANNEL_KEYS.some((c) => key === c || key.startsWith(`${c} `));
}

function decorateGroup(group, suggestion = null) {
  return {
    ...group,
    // OUTROS = sem entidade identificável: nunca decidível em grupo.
    // Backend manda as flags; fallback para respostas antigas.
    decidable: group.decidable ?? !group.entityKey.startsWith('OUTROS'),
    isChannel: group.isChannel ?? isChannelKey(group.entityKey),
    suggestedCategoryId: suggestion?.categoryId || null,
    suggestionConfidence: suggestion?.confidence || 0,
    selectedCategoryId: suggestion?.categoryId || '',
    createRule: false, // regra opt-in
    createEntity: false,
    applying: false
  };
}

export function useUncategorizedGroups({ onApplied }) {
  const { t } = useI18n();
  const loading = ref(false);
  const errorMessage = ref('');
  const feedbackMessage = ref('');
  const totalUncategorized = ref(0);
  const groups = ref([]);
  const anyApplying = computed(() => groups.value.some((group) => group.applying) || batchApplying.value);
  const groupQuery = ref('');
  const filteredGroups = computed(() => {
    const needle = groupQuery.value.trim().toLowerCase();
    if (!needle) return groups.value;
    return groups.value.filter((g) => `${g.entityKey} ${g.sampleDescription || ''}`.toLowerCase().includes(needle));
  });
  const bulkCategoryId = ref('');
  const newCategoryName = ref('');
  const bulkCreateEntity = ref(false);
  const bulkCreateRule = ref(false); // regra opt-in
  const batchApplying = ref(false);
  const invalidKeys = ref([]); // grupos destacados após tentativa sem categoria
  const { sortKey, sortDir, toggleSort, sortedRows: sortedGroups } = useSortable({
    key: 'uncategorized-groups',
    rows: () => filteredGroups.value,
    columns: {
      entityKey: {}, count: { defaultDir: 'desc' },
      totalAmount: { defaultDir: 'desc' }, lastDate: { defaultDir: 'desc' }
    },
    defaultSort: { key: 'count', dir: 'desc' }
  });
  const groupSelection = useBatchSelection(() => sortedGroups.value, (group) => group.entityKey);
  const selectedValid = computed(() => groupSelection.selectedItems.value
    .filter((g) => g.decidable && Number(bulkCategoryId.value || g.selectedCategoryId)));
  const selectedSkipped = computed(() => groupSelection.selectedItems.value
    .filter((g) => !g.decidable || !Number(bulkCategoryId.value || g.selectedCategoryId)));

  async function loadGroups() {
    loading.value = true;
    errorMessage.value = '';
    feedbackMessage.value = '';
    try {
      const res = await transactionService.getUncategorizedGroups();
      // Pré-preencher com a sugestão do motor calibrado (exceções).
      const suggested = new Map();
      try {
        let cursor = null;
        for (let page = 0; page < 10; page += 1) {
          const exc = await automationService.getExceptions(cursor, 30);
          for (const g of exc.exceptions || []) {
            if (g.suggested_category_id) suggested.set(g.group_key, { categoryId: g.suggested_category_id, confidence: g.confidence || 0 });
          }
          cursor = exc.next_cursor;
          if (!cursor) break;
        }
      } catch { /* sugestões são opcionais; validação abaixo protege */ }
      totalUncategorized.value = res.totalUncategorized;
      groups.value = res.groups.map((g) => decorateGroup(g, suggested.get(g.entityKey) || null));
      groupSelection.clear();
    } catch (error) {
      errorMessage.value = error.message;
    } finally {
      loading.value = false;
    }
  }

  async function applyGroupCore(group, categoryId, { createRule, createEntity }) {
    await transactionService.bulkUpdate({ ids: group.transactionIds, category_id: categoryId });
    if (createRule) {
      await ruleService.create({ keyword: group.entityKey, match_type: 'CONTAINS', category_id: categoryId });
    }
    if (createEntity) {
      await personService.bulkCreate([{ name: toEntityTitleCase(group.entityKey), type: 'ENTITY' }]);
    }
  }

  async function handleApplyGroup(group) {
    if (group.applying || batchApplying.value || !group.selectedCategoryId) return;
    group.applying = true;
    errorMessage.value = '';
    try {
      await applyGroupCore(group, Number(group.selectedCategoryId), group);
      groups.value = groups.value.filter((g) => g.entityKey !== group.entityKey);
      totalUncategorized.value = Math.max(0, totalUncategorized.value - group.count);
      const extras = [];
      if (group.createRule) extras.push(t('regra criada'));
      if (group.createEntity) extras.push(t('entidade criada'));
      const suffix = extras.length > 0 ? ` (${extras.join(', ')})` : '';
      feedbackMessage.value = t('"{0}" ({1} mov.) categorizado{2}.', [group.entityKey, group.count, suffix]);
      onApplied();
    } catch (error) {
      errorMessage.value = error.message;
    } finally {
      group.applying = false;
    }
  }

  // Lote: categoria do lote (ou a de cada grupo), criar entidade/regra
  // para todos os selecionados. Falhas ficam selecionadas e reportadas.
  async function applySelectedGroups(categoryOverride = null) {
    if (batchApplying.value) return;
    const selected = groupSelection.selectedItems.value;
    const chosen = selected
      .filter((group) => group.decidable)
      .map((group) => ({ group, categoryId: Number(categoryOverride || bulkCategoryId.value || group.selectedCategoryId) }))
      .filter((item) => item.categoryId);
    const skipped = selected.length - chosen.length;
    const skippedMovements = selected
      .filter((g) => !chosen.some((c) => c.group === g))
      .reduce((sum, g) => sum + g.count, 0);
    if (!chosen.length) {
      invalidKeys.value = selected.filter((g) => g.decidable).map((g) => g.entityKey);
      errorMessage.value = t('Nada aplicado: {0} grupo(s) selecionado(s) sem categoria ({1} movimentos). Escolhe a categoria de cada grupo ou uma categoria do lote.', [skipped, skippedMovements]);
      return;
    }
    invalidKeys.value = selected.filter((g) => !chosen.some((c) => c.group === g)).map((g) => g.entityKey);
    const chosenMovements = chosen.reduce((sum, c) => sum + c.group.count, 0);
    const chosenTotal = isPrivacyMasked() ? PRIVACY_MASK : (chosen.reduce((sum, c) => sum + (c.group.totalAmount || 0), 0) / 100).toFixed(2);
    const rulesCount = chosen.filter((c) => bulkCreateRule.value || c.group.createRule).length;
    const summary = t('Resumo: {0} grupos, {1} movimentos, {2} € no total, {3} regra(s) a aprender. Movimentos já confirmados não são alterados.', [chosen.length, chosenMovements, chosenTotal, rulesCount]);
    const confirmText = skipped
      ? `${summary} ` + t('{0} grupo(s) sem categoria ({1} movimentos) ficam por categorizar.', [skipped, skippedMovements])
      : summary;
    if (!await confirmDialog(confirmText)) return;
    batchApplying.value = true;
    errorMessage.value = '';
    try {
      // UM pedido transacional: antes era 1 pedido/grupo e batia no
      // rate limit próprio (429) com falhas parciais.
      const result = await automationService.groupsBulk({
        items: chosen.map(({ group, categoryId }) => ({
          entity_key: group.entityKey,
          category_id: categoryId,
          expected_count: group.count,
          create_rule: bulkCreateRule.value || group.createRule,
          create_entity: bulkCreateEntity.value || group.createEntity
        }))
      });
      const applied = result.applied_groups ?? chosen.length;
      const movements = result.applied_movements ?? chosenMovements;
      const doneKeys = new Set(chosen.map((c) => c.group.entityKey));
      groups.value = groups.value.filter((g) => !doneKeys.has(g.entityKey));
      totalUncategorized.value = result.remaining_uncategorized
        ?? Math.max(0, totalUncategorized.value - movements);
      groupSelection.clear();
      feedbackMessage.value = skipped
        ? t('{0} grupos categorizados em lote ({1} movimentos). {2} grupo(s) ignorado(s) sem categoria ({3} movimentos).', [applied, movements, skipped, skippedMovements])
        : t('{0} grupos categorizados em lote ({1} movimentos).', [applied, movements]);
      onApplied();
    } catch (error) {
      // Erro resumido do servidor; seleção mantém-se para corrigir/repetir.
      errorMessage.value = error.message;
    } finally {
      batchApplying.value = false;
    }
  }

  // Faixas claras: >=80% aceita em lote (com confirmação/resumo);
  // 70-79% só seleciona para rever grupo a grupo antes de aplicar.
  const SUGGESTION_THRESHOLD = 80;
  const MEDIUM_THRESHOLD = 70;
  const highConfidenceGroups = computed(() => groups.value
    .filter((g) => g.decidable && !g.isChannel && g.suggestedCategoryId && g.suggestionConfidence >= SUGGESTION_THRESHOLD));
  const mediumConfidenceGroups = computed(() => groups.value
    .filter((g) => g.decidable && !g.isChannel && g.suggestedCategoryId
      && g.suggestionConfidence >= MEDIUM_THRESHOLD && g.suggestionConfidence < SUGGESTION_THRESHOLD));
  async function acceptHighConfidenceSuggestions() {
    if (batchApplying.value || !highConfidenceGroups.value.length) return;
    groupSelection.selectWhere((g) => highConfidenceGroups.value.includes(g));
    bulkCategoryId.value = '';
    await applySelectedGroups();
  }
  function selectMediumConfidenceSuggestions() {
    if (batchApplying.value || !mediumConfidenceGroups.value.length) return;
    groupSelection.selectWhere((g) => mediumConfidenceGroups.value.includes(g));
    bulkCategoryId.value = '';
    feedbackMessage.value = t('{0} grupo(s) com sugestão 70–79% selecionado(s) para reveres antes de aplicar.', [mediumConfidenceGroups.value.length]);
  }

  async function createCategoryAndApply() {
    const name = newCategoryName.value.trim();
    if (!name || batchApplying.value) return;
    try {
      const created = await categoryService.create({ name, type: 'BOTH', color: '#64748B' });
      const categoryId = created?.id || created?.category?.id;
      if (!categoryId) throw new Error(t('Categoria criada sem identificador devolvido.'));
      newCategoryName.value = '';
      bulkCategoryId.value = categoryId;
      await applySelectedGroups(categoryId);
    } catch (error) {
      errorMessage.value = error.message;
    }
  }

  return {
    loading, errorMessage, feedbackMessage, totalUncategorized, groups,
    anyApplying, groupQuery, bulkCategoryId, newCategoryName,
    bulkCreateEntity, bulkCreateRule, batchApplying,
    sortKey, sortDir, toggleSort, sortedGroups, groupSelection, selectedValid, selectedSkipped,
    loadGroups, handleApplyGroup, applySelectedGroups, createCategoryAndApply,
    SUGGESTION_THRESHOLD, highConfidenceGroups, acceptHighConfidenceSuggestions,
    MEDIUM_THRESHOLD, mediumConfidenceGroups, selectMediumConfidenceSuggestions, invalidKeys
  };
}
