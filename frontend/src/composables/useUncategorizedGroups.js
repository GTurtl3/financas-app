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
import { useBatchSelection } from './useBatchSelection.js';
import { useSortable } from './useSortable.js';

function toEntityTitleCase(text) {
  return String(text || '')
    .toLowerCase()
    .split(' ')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function decorateGroup(group) {
  return {
    ...group,
    selectedCategoryId: '',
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

  async function loadGroups() {
    loading.value = true;
    errorMessage.value = '';
    feedbackMessage.value = '';
    try {
      const res = await transactionService.getUncategorizedGroups();
      totalUncategorized.value = res.totalUncategorized;
      groups.value = res.groups.map(decorateGroup);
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
    const chosen = groupSelection.selectedItems.value
      .map((group) => ({ group, categoryId: Number(categoryOverride || bulkCategoryId.value || group.selectedCategoryId) }))
      .filter((item) => item.categoryId);
    if (!chosen.length) {
      errorMessage.value = t('Seleciona grupos e uma categoria para aplicar em lote.');
      return;
    }
    if (!window.confirm(t('Aplicar categoria a {0} grupos selecionados? Podes rever depois em Movimentos.', [chosen.length]))) return;
    batchApplying.value = true;
    errorMessage.value = '';
    let applied = 0;
    let movements = 0;
    const failures = [];
    for (const { group, categoryId } of chosen) {
      try {
        await applyGroupCore(group, categoryId, {
          createRule: bulkCreateRule.value || group.createRule,
          createEntity: bulkCreateEntity.value || group.createEntity
        });
        applied += 1;
        movements += group.count;
        groups.value = groups.value.filter((g) => g.entityKey !== group.entityKey);
      } catch (error) {
        failures.push(`${group.entityKey}: ${error.message}`);
      }
    }
    totalUncategorized.value = Math.max(0, totalUncategorized.value - movements);
    groupSelection.selectWhere((group) => failures.some((f) => f.startsWith(`${group.entityKey}:`)));
    feedbackMessage.value = t('{0} grupos categorizados em lote ({1} movimentos).', [applied, movements]);
    if (failures.length) errorMessage.value = failures.join(' · ');
    batchApplying.value = false;
    if (applied) onApplied();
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
    sortKey, sortDir, toggleSort, sortedGroups, groupSelection,
    loadGroups, handleApplyGroup, applySelectedGroups, createCategoryAndApply
  };
}
