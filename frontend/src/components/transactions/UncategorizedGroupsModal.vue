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
const { sortKey, sortDir, toggleSort, sortedRows: sortedGroups } = useSortable({
  key: 'uncategorized-groups',
  rows: () => filteredGroups.value,
  columns: {
    entityKey: {}, count: { defaultDir: 'desc' },
    totalAmount: { defaultDir: 'desc' }, lastDate: { defaultDir: 'desc' }
  },
  defaultSort: { key: 'count', dir: 'desc' }
});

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
    createRule: true,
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
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    loading.value = false;
  }
}

// Main Logic
async function handleApplyGroup(group) {
  if (group.applying || !group.selectedCategoryId) return;
  group.applying = true;
  errorMessage.value = '';

  try {
    const categoryId = Number(group.selectedCategoryId);
    await transactionService.bulkUpdate({
      ids: group.transactionIds,
      category_id: categoryId
    });

    if (group.createRule) {
      await ruleService.create({
        keyword: group.entityKey,
        match_type: 'CONTAINS',
        category_id: categoryId
      });
    }

    if (group.createEntity) {
      await personService.bulkCreate([
        { name: toEntityTitleCase(group.entityKey), type: 'ENTITY' }
      ]);
    }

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

      <div v-if="errorMessage" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-xs text-negative" role="alert">
        {{ errorMessage }}
      </div>

      <div v-if="feedbackMessage" class="rounded-lg bg-positive-soft border border-positive-line p-3 text-xs text-positive-strong" role="status">
        {{ feedbackMessage }}
      </div>

      <label class="flex max-w-sm flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Pesquisar entidades') }}
        <input v-model="groupQuery" type="search" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" :placeholder="t('Pesquisar entidades')" />
      </label>
      <div class="flex-1 overflow-y-auto border border-line rounded-xl">
        <div v-if="loading" class="p-8 text-sm text-muted text-center">
{{ t('A agrupar movimentos sem categoria...') }} </div>

        <div v-else-if="groups.length === 0" class="p-8 text-sm text-muted text-center">
{{ t('Todos os movimentos elegíveis já estão categorizados!') }} </div>

        <table v-else class="w-full text-left text-sm">
          <thead class="bg-surface-2 border-b border-line text-xs uppercase text-muted sticky top-0">
            <tr>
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