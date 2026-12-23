<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { useModalFocus } from '../../composables/useModalFocus.js';
import { computed, ref, watch } from 'vue';
import { Layers, Check } from 'lucide-vue-next';
import { transactionService } from '../../services/transactionService.js';
import { ruleService } from '../../services/ruleService.js';
import { personService } from '../../services/personService.js';
import { formatCents, formatDatePt } from '../../utils/formatters.js';
import SortableTh from '../SortableTh.vue';
import { categoryService } from '../../services/categoryService.js';
import { useBatchSelection } from '../../composables/useBatchSelection.js';
import UiBatchToolbar from '../ui/UiBatchToolbar.vue';
import UiButton from '../ui/UiButton.vue';
import UiAlert from '../ui/UiAlert.vue';
import UiLoadingState from '../ui/UiLoadingState.vue';
import UiEmptyState from '../ui/UiEmptyState.vue';
import { useSortable } from '../../composables/useSortable.js';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  categories: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'applied']);
const { dialogRef, titleId } = useModalFocus(() => props.open, () => { if (!anyApplying.value) emit('close'); });

// Variables
const loading = ref(false);
const errorMessage = ref('');
const feedbackMessage = ref('');
const totalUncategorized = ref(0);
const groups = ref([]);
const anyApplying = computed(() => groups.value.some((group) => group.applying));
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

// Helper Methods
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

// Main Logic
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
    emit('applied');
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
  if (applied) emit('applied');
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

// Lifecycle
watch(() => props.open, (isOpen) => {
  if (isOpen) loadGroups();
});
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 p-4" ref="dialogRef" tabindex="-1" role="dialog" aria-modal="true" :aria-labelledby="titleId">
    <div class="w-full max-w-5xl rounded-2xl bg-surface p-6 shadow-xl space-y-4 max-h-[90dvh] flex flex-col">
      <div class="flex items-center justify-between gap-4">
        <div class="flex items-center gap-2.5">
          <div class="w-9 h-9 rounded-lg bg-accent-soft text-accent flex items-center justify-center">
            <Layers class="w-5 h-5" />
          </div>
          <div>
            <h2 class="text-lg font-bold text-ink" :id="titleId">{{ t('Categorizar Backlog por Entidade') }}</h2>
            <p class="text-xs text-muted">
              {{ totalUncategorized }} {{ t('movimento(s) sem categoria agrupados em') }} {{ groups.length }} {{ t('entidade(s)') }} · {{ t('escolhe a categoria de cada grupo e aplica em lote') }} </p>
          </div>
        </div>
        <button type="button" class="btn-icon -mr-2 -mt-2 text-lg leading-none" :aria-label="t('Fechar')" :disabled="anyApplying" @click="emit('close')">✕</button>
      </div>

      <UiAlert v-if="errorMessage" variant="error">{{ errorMessage }}</UiAlert>
      <UiAlert v-if="feedbackMessage" variant="success">{{ feedbackMessage }}</UiAlert>

      <label class="flex max-w-sm flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Pesquisar entidades') }}
        <input v-model="groupQuery" type="search" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" :placeholder="t('Pesquisar entidades')" />
      </label>
      <UiBatchToolbar :total="sortedGroups.length" :selected-count="groupSelection.selectedCount.value" :busy="batchApplying"
        @select-all="groupSelection.selectAll()" @select-none="groupSelection.selectNone()">
        <label class="flex items-center gap-2 text-sm text-ink">{{ t('Categoria do lote') }}
          <select v-model="bulkCategoryId" class="input w-auto" :aria-label="t('Categoria do lote')">
            <option value="">{{ t('Usar a de cada grupo') }}</option>
            <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
          </select>
        </label>
        <label class="flex min-h-11 items-center gap-2 text-sm text-ink">
          <input v-model="bulkCreateEntity" type="checkbox" class="h-5 w-5" />{{ t('Criar entidade') }}
        </label>
        <label class="flex min-h-11 items-center gap-2 text-sm text-ink">
          <input v-model="bulkCreateRule" type="checkbox" class="h-5 w-5" />{{ t('Criar regra') }}
        </label>
        <UiButton variant="primary" :disabled="batchApplying || groupSelection.selectedCount.value === 0" :loading="batchApplying" @click="applySelectedGroups()">
          {{ t('Aplicar selecionados ({0})', [groupSelection.selectedCount.value]) }}
        </UiButton>
      </UiBatchToolbar>
      <div class="flex flex-wrap items-end gap-2">
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Nova categoria para os selecionados') }}
          <input v-model="newCategoryName" type="text" class="input w-56" :placeholder="t('Nome da nova categoria')" />
        </label>
        <UiButton :disabled="batchApplying || !newCategoryName.trim() || groupSelection.selectedCount.value === 0" @click="createCategoryAndApply">
          {{ t('Criar categoria e aplicar') }}
        </UiButton>
      </div>
      <div class="flex-1 overflow-y-auto border border-line rounded-xl">
        <UiLoadingState v-if="loading" :label="t('A agrupar movimentos sem categoria...')" />
        <UiEmptyState v-else-if="groups.length === 0" :title="t('Todos os movimentos elegíveis já estão categorizados!')" />

        <table v-else class="w-full text-left text-sm">
          <thead class="bg-surface-2 border-b border-line text-xs uppercase text-muted sticky top-0">
            <tr>
              <th class="px-4 py-2.5"><span class="sr-only">{{ t('Selecionar') }}</span></th>
              <SortableTh class="px-4 py-2.5" column="entityKey" :label="t('Entidade')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-4 py-2.5" column="count" align="center" :label="t('Qtd.')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-4 py-2.5" column="totalAmount" align="right" :label="t('Total')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-4 py-2.5" column="lastDate" :label="t('Última data')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <th class="px-4 py-2.5">{{ t('Categoria') }}</th>
              <th class="px-4 py-2.5 text-center">{{ t('Regra Auto') }}</th>
              <th class="px-4 py-2.5 text-center">{{ t('Criar Entidade') }}</th>
              <th class="px-4 py-2.5 text-right">{{ t('Ação') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr v-for="group in sortedGroups" :key="group.entityKey" class="hover:bg-surface-2">
              <td class="px-4 py-3">
                <label class="inline-flex min-h-11 min-w-11 items-center justify-center">
                  <input type="checkbox" class="h-5 w-5" :checked="groupSelection.isSelected(group)"
                    :aria-label="t('Selecionar grupo {0}', [group.entityKey])"
                    @change="groupSelection.toggle(group, $event.target.checked)" />
                </label>
              </td>
              <td class="px-4 py-3 max-w-xs">
                <p class="font-semibold text-ink">{{ group.entityKey }}</p>
                <p class="text-xs text-muted truncate" :title="group.sampleDescription">
{{ t('Ex.:') }} {{ group.sampleDescription }}
                </p>
              </td>
              <td class="px-4 py-3 text-center">
                <span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-surface-2 text-ink-2">
                  {{ group.count }}
                </span>
              </td>
              <td
                class="px-4 py-3 text-right font-semibold whitespace-nowrap"
                :class="group.totalAmount >= 0 ? 'text-positive' : 'text-ink'"
              >
                {{ formatCents(group.totalAmount) }}
              </td>
              <td class="px-4 py-3 whitespace-nowrap text-xs text-ink-2">{{ group.lastDate ? formatDatePt(group.lastDate) : '—' }}</td>
              <td class="px-4 py-3">
                <select
                  v-model="group.selectedCategoryId"
                  :aria-label="t('Categoria para {0}', [group.entityKey])"
                  class="min-h-11 w-full min-w-[160px] rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-xs focus:border-primary"
                >
                  <option value="">{{ t('Selecionar categoria...') }}</option>
                  <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
                </select>
              </td>
              <td class="px-4 py-3 text-center">
                <label class="inline-flex min-h-11 min-w-11 items-center justify-center">
                  <input
                    v-model="group.createRule"
                    type="checkbox"
                    :title="t('Criar regra automática para esta palavra-chave')"
                    :aria-label="t('Criar regra automática para {0}', [group.entityKey])"
                    class="rounded border-line-strong text-positive focus:ring-focus"
                  />
                </label>
              </td>
              <td class="px-4 py-3 text-center">
                <label class="inline-flex min-h-11 min-w-11 items-center justify-center">
                  <input
                    v-model="group.createEntity"
                    type="checkbox"
                    :title="t('Criar perfil de Entidade em Pessoas & Entidades')"
                    :aria-label="t('Criar entidade {0}', [group.entityKey])"
                    class="rounded border-line-strong text-accent focus:ring-accent"
                  />
                </label>
              </td>
              <td class="px-4 py-3 text-right">
                <button
                  type="button"
                  :disabled="!group.selectedCategoryId || group.applying"
                  class="inline-flex min-h-11 items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink hover:bg-primary-hover" :aria-label="t('Aplicar categoria a {0}', [group.entityKey])"
                  @click="handleApplyGroup(group)"
                >
                  <Check class="w-3.5 h-3.5" />
                  {{ group.applying ? t('A aplicar…') : t('Aplicar') }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="flex justify-end">
        <button type="button" class="rounded-lg border border-line-strong px-4 py-2 text-sm text-ink-2 hover:bg-surface-2" :disabled="anyApplying" @click="emit('close')">
{{ t('Fechar') }} </button>
      </div>
    </div>
  </div>
</template>