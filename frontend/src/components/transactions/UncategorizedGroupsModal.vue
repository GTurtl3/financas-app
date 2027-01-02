<script setup>
// Categorizar backlog por entidade: UiModal + UiDataTable; lógica em
// useUncategorizedGroups. Regra/entidade são sempre opt-in.
import { computed, nextTick, watch } from 'vue';
import { Layers, Check } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
import { formatCents, formatDatePt } from '../../utils/formatters.js';
import { useUncategorizedGroups } from '../../composables/useUncategorizedGroups.js';
import SortableTh from '../SortableTh.vue';
import UiAlert from '../ui/UiAlert.vue';
import UiBadge from '../ui/UiBadge.vue';
import UiBatchToolbar from '../ui/UiBatchToolbar.vue';
import UiButton from '../ui/UiButton.vue';
import UiCheckbox from '../ui/UiCheckbox.vue';
import UiDataTable from '../ui/UiDataTable.vue';
import UiEmptyState from '../ui/UiEmptyState.vue';
import UiInput from '../ui/UiInput.vue';
import UiLoadingState from '../ui/UiLoadingState.vue';
import UiModal from '../ui/UiModal.vue';
import UiSelect from '../ui/UiSelect.vue';
const { t } = useI18n();

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  categories: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'applied']);
const {
  loading, errorMessage, feedbackMessage, totalUncategorized, groups,
  anyApplying, groupQuery, bulkCategoryId, newCategoryName,
  bulkCreateEntity, bulkCreateRule, batchApplying,
  sortKey, sortDir, toggleSort, sortedGroups, groupSelection, selectedValid, selectedSkipped,
  loadGroups, handleApplyGroup, applySelectedGroups, createCategoryAndApply,
  SUGGESTION_THRESHOLD, highConfidenceGroups, acceptHighConfidenceSuggestions,
  mediumConfidenceGroups, selectMediumConfidenceSuggestions, invalidKeys
} = useUncategorizedGroups({ onApplied: () => emit('applied') });

const columns = computed(() => [
  { key: 'select', label: t('Selecionar') },
  { key: 'entityKey', label: t('Entidade'), cellClass: 'max-w-xs' },
  { key: 'count', label: t('Qtd.'), align: 'center' },
  { key: 'totalAmount', label: t('Total'), align: 'right', cellClass: 'font-semibold whitespace-nowrap' },
  { key: 'lastDate', label: t('Última data'), cellClass: 'whitespace-nowrap text-xs text-ink-2' },
  { key: 'category', label: t('Categoria') },
  { key: 'createRule', label: t('Regra Auto'), align: 'center' },
  { key: 'createEntity', label: t('Criar Entidade'), align: 'center' },
  { key: 'action', label: t('Ação'), align: 'right' }
]);
const sortableColumns = ['entityKey', 'count', 'totalAmount', 'lastDate'];

async function handleApplySelected() {
  await applySelectedGroups();
  if (invalidKeys.value.length) {
    await nextTick();
    document.querySelector('[data-invalid-group="true"] select')?.focus();
  }
}

// Lifecycle
watch(() => props.open, (isOpen) => {
  if (isOpen) loadGroups();
});
</script>

<template>
  <UiModal :open="open" size="xl" :busy="anyApplying" panel-class="flex flex-col"
    :title="t('Categorizar Backlog por Entidade')" @close="emit('close')">
    <template #header="{ titleId }">
      <div class="flex items-center gap-2.5">
        <div class="w-9 h-9 rounded-lg bg-accent-soft text-accent flex items-center justify-center" aria-hidden="true">
          <Layers class="w-5 h-5" />
        </div>
        <div>
          <h2 class="text-lg font-bold text-ink" :id="titleId">{{ t('Categorizar Backlog por Entidade') }}</h2>
          <p class="text-xs text-muted">
            {{ totalUncategorized }} {{ t('movimento(s) sem categoria agrupados em') }} {{ groups.length }} {{ t('entidade(s)') }} · {{ t('escolhe a categoria de cada grupo e aplica em lote') }}
          </p>
        </div>
      </div>
    </template>

    <div class="flex min-h-0 flex-col gap-4">
      <UiAlert v-if="errorMessage" variant="error">{{ errorMessage }}</UiAlert>
      <UiAlert v-if="feedbackMessage" variant="success">{{ feedbackMessage }}</UiAlert>

      <UiInput v-model="groupQuery" type="search" class="max-w-sm"
        :label="t('Pesquisar entidades')" label-class="text-xs"
        :placeholder="t('Pesquisar entidades')" />

      <UiBatchToolbar :total="sortedGroups.length" :selected-count="groupSelection.selectedCount.value"
        :busy="batchApplying" @select-all="groupSelection.selectWhere((g) => g.decidable && !g.isChannel)"
        @select-none="groupSelection.selectNone()">
        <div class="flex items-center gap-2 text-sm text-ink">
          <span aria-hidden="true">{{ t('Categoria do lote') }}</span>
          <UiSelect v-model="bulkCategoryId" :aria-label="t('Categoria do lote')" input-class="w-auto">
            <option value="">{{ t('Usar a de cada grupo') }}</option>
            <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
          </UiSelect>
        </div>
        <UiCheckbox v-model="bulkCreateEntity" class="text-sm text-ink">{{ t('Criar entidade') }}</UiCheckbox>
        <UiCheckbox v-model="bulkCreateRule" class="text-sm text-ink">{{ t('Criar regra') }}</UiCheckbox>
        <UiButton variant="primary" :loading="batchApplying"
          :disabled="batchApplying || groupSelection.selectedCount.value === 0"
          @click="handleApplySelected">
          {{ selectedSkipped.length && selectedValid.length
            ? t('Aplicar a {0} grupos prontos (ignorar {1} sem categoria)', [selectedValid.length, selectedSkipped.length])
            : t('Aplicar selecionados ({0})', [groupSelection.selectedCount.value]) }}
        </UiButton>
      </UiBatchToolbar>

      <div class="flex flex-wrap items-center gap-2 text-sm text-ink" role="status">
        <span>{{ t('Selecionados: {0} · Prontos: {1} · Sem categoria: {2}', [groupSelection.selectedCount.value, selectedValid.length, selectedSkipped.length]) }}</span>
        <UiButton variant="secondary" :disabled="batchApplying || !highConfidenceGroups.length"
          @click="acceptHighConfidenceSuggestions">
          {{ t('Aceitar sugestões ≥{0}% ({1} grupos)', [SUGGESTION_THRESHOLD, highConfidenceGroups.length]) }}
        </UiButton>
        <UiButton variant="secondary" :disabled="batchApplying || !mediumConfidenceGroups.length"
          @click="selectMediumConfidenceSuggestions">
          {{ t('Selecionar sugestões 70–79% para rever ({0} grupos)', [mediumConfidenceGroups.length]) }}
        </UiButton>
        <span v-if="selectedSkipped.length" class="text-warning-ink">{{ t('Sem categoria não é aplicado — fica como exceção manual.') }}</span>
      </div>

      <div class="flex flex-wrap items-end gap-2">
        <UiInput v-model="newCategoryName" class="w-56"
          :label="t('Nova categoria para os selecionados')" label-class="text-xs"
          :placeholder="t('Nome da nova categoria')" />
        <UiButton :disabled="batchApplying || !newCategoryName.trim() || groupSelection.selectedCount.value === 0"
          @click="createCategoryAndApply">
          {{ t('Criar categoria e aplicar') }}
        </UiButton>
      </div>

      <div class="flex-1 overflow-y-auto border border-line rounded-xl">
        <UiLoadingState v-if="loading" :label="t('A agrupar movimentos sem categoria...')" />
        <UiEmptyState v-else-if="groups.length === 0"
          :title="t('Todos os movimentos elegíveis já estão categorizados!')" />
        <UiDataTable v-else :framed="false" head-class="sticky top-0" :columns="columns"
          :rows="sortedGroups" :row-key="(group) => group.entityKey"
          :caption="t('Categorizar Backlog por Entidade')">
          <template #head-select>
            <th scope="col" class="px-4 py-2.5"><span class="sr-only">{{ t('Selecionar') }}</span></th>
          </template>
          <template v-for="column in sortableColumns" :key="column" #[`head-${column}`]>
            <SortableTh class="px-4 py-2.5" :column="column"
              :label="columns.find((c) => c.key === column).label"
              :align="column === 'count' ? 'center' : column === 'totalAmount' ? 'right' : 'left'"
              :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
          </template>

          <template #cell-select="{ row: group }">
            <UiCheckbox class="min-w-11 justify-center" :model-value="groupSelection.isSelected(group)"
              :disabled="!group.decidable"
              :aria-label="t('Selecionar grupo {0}', [group.entityKey])"
              @change="(checked) => groupSelection.toggle(group, checked)" />
          </template>
          <template #cell-entityKey="{ row: group }">
            <p class="font-semibold text-ink">{{ group.entityKey }}
              <UiBadge v-if="!group.decidable" variant="warning">{{ t('sem entidade — rever à mão') }}</UiBadge>
              <UiBadge v-else-if="group.isChannel" variant="warning">{{ t('canal/contraparte — não é categoria') }}</UiBadge>
              <UiBadge v-else-if="group.suggestedCategoryId"
                :variant="group.suggestionConfidence >= 90 ? 'positive' : group.suggestionConfidence >= 80 ? 'info' : 'warning'">{{ t('sugestão {0}%', [group.suggestionConfidence]) }}</UiBadge>
            </p>
            <p class="text-xs text-muted truncate" :title="group.sampleDescription">
              {{ t('Ex.:') }} {{ group.sampleDescription }}
            </p>
          </template>
          <template #cell-count="{ row: group }">
            <UiBadge class="font-semibold">{{ group.count }}</UiBadge>
          </template>
          <template #cell-totalAmount="{ row: group }">
            <span :class="group.totalAmount >= 0 ? 'text-positive' : 'text-ink'">
              {{ formatCents(group.totalAmount) }}
            </span>
          </template>
          <template #cell-lastDate="{ row: group }">
            {{ group.lastDate ? formatDatePt(group.lastDate) : '—' }}
          </template>
          <template #cell-category="{ row: group }">
            <span :data-invalid-group="invalidKeys.includes(group.entityKey) && !group.selectedCategoryId ? 'true' : undefined">
            <UiSelect v-model="group.selectedCategoryId" :disabled="!group.decidable"
              :error="invalidKeys.includes(group.entityKey) && !group.selectedCategoryId ? t('Escolhe uma categoria') : ''"
              :aria-label="t('Categoria para {0}', [group.entityKey])"
              input-class="min-w-[160px] px-2.5 py-1.5 text-xs">
              <option value="">{{ t('Selecionar categoria...') }}</option>
              <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
            </UiSelect>
            </span>
          </template>
          <template #cell-createRule="{ row: group }">
            <UiCheckbox v-model="group.createRule" class="min-w-11 justify-center"
              :title="t('Criar regra automática para esta palavra-chave')"
              :aria-label="t('Criar regra automática para {0}', [group.entityKey])" />
          </template>
          <template #cell-createEntity="{ row: group }">
            <UiCheckbox v-model="group.createEntity" class="min-w-11 justify-center"
              :title="t('Criar perfil de Entidade em Pessoas & Entidades')"
              :aria-label="t('Criar entidade {0}', [group.entityKey])" />
          </template>
          <template #cell-action="{ row: group }">
            <UiButton variant="primary" class="gap-1 px-3 py-1.5 text-xs"
              :disabled="!group.decidable || !group.selectedCategoryId || group.applying" :loading="group.applying"
              :aria-label="t('Aplicar categoria a {0}', [group.entityKey])"
              @click="handleApplyGroup(group)">
              <Check class="w-3.5 h-3.5" aria-hidden="true" />
              {{ group.applying ? t('A aplicar…') : t('Aplicar') }}
            </UiButton>
          </template>
        </UiDataTable>
      </div>

      <div class="flex justify-end">
        <UiButton :disabled="anyApplying" @click="emit('close')">{{ t('Fechar') }}</UiButton>
      </div>
    </div>
  </UiModal>
</template>
