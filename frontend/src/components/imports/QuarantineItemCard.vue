<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { computed, ref } from 'vue';
import { formatCents, formatDatePt, getTransactionTypeMeta } from '../../utils/formatters.js';

// Props & Emits
const props = defineProps({
  item: { type: Object, required: true },
  categories: { type: Array, default: () => [] },
  selected: { type: Boolean, default: false }
});

const emit = defineEmits(['resolve', 'toggle-select']);

// Variables
const TYPES = ['EXPENSE', 'INCOME', 'TRANSFER', 'REFUND', 'DEBT_SETTLEMENT'];
const selectedCategoryId = ref(props.item.suggested_category_id ?? '');
const selectedType = ref(props.item.suggested_type || 'EXPENSE');

// Computed
const reasonLabel = computed(() =>
  props.item.reason === 'EXACT_HASH'
    ? t('Duplicado exato de um movimento já importado')
    : t('Movimento muito semelhante a um já importado (±2 dias)')
);

const hasMatch = computed(() => Boolean(props.item.matched_description));

// Helper Methods
function resolve(action) {
  emit('resolve', {
    id: props.item.id,
    action,
    category_id: selectedCategoryId.value ? Number(selectedCategoryId.value) : null,
    type: selectedType.value
  });
}
</script>

<template>
  <div class="bg-surface rounded-xl border border-warning-line shadow-sm p-5 space-y-4">
    <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
      <div class="min-w-0 flex gap-3">
        <input type="checkbox" class="mt-1 h-5 w-5 shrink-0" :checked="selected"
          :aria-label="t('Selecionar movimento em quarentena')" @change="emit('toggle-select', item.id)" />
        <div class="min-w-0">
        <p class="text-sm font-semibold text-ink">{{ item.description }}</p>
        <p class="text-xs text-muted mt-1">
          {{ formatDatePt(item.date) }} · {{ item.account_name }} · {{ reasonLabel }}
        </p>
        <p class="text-xs mt-1"><strong>{{ item.duplicate_confidence }}%</strong> {{ t('confiança de duplicado') }} · {{ item.recommendation === 'IGNORE' ? t('Recomendado ignorar') : t('Rever manualmente') }}</p>
        </div>
      </div>
      <p
        class="text-base font-semibold whitespace-nowrap"
        :class="item.amount >= 0 ? 'text-positive' : 'text-ink'"
      >
        {{ formatCents(item.amount) }}
      </p>
    </div>

    <div
      v-if="hasMatch"
      class="rounded-lg bg-surface-2 border border-line p-3 text-xs text-ink-2"
    >
      <span class="font-medium text-ink-2">{{ t('Já existe:') }}</span>
      {{ item.matched_description }} · {{ formatDatePt(item.matched_date) }} ·
      {{ formatCents(item.matched_amount) }}
    </div>

    <div class="flex flex-col lg:flex-row lg:items-end gap-3">
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">
{{ t('Categoria ao importar') }} <select
          v-model="selectedCategoryId"
          class="rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink"
        >
          <option value="">{{ t('Sem categoria') }}</option>
          <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
        </select>
      </label>

      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">
{{ t('Tipo ao importar') }} <select
          v-model="selectedType"
          class="rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink"
        >
          <option v-for="type in TYPES" :key="type" :value="type">
            {{ t(getTransactionTypeMeta(type).label) }}
          </option>
        </select>
      </label>

      <div class="flex items-center gap-2 lg:ml-auto">
        <button
          type="button"
          class="rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink-2 hover:bg-surface-2"
          @click="resolve('IGNORE')"
        >
{{ t('Ignorar (duplicado)') }} </button>
        <button
          type="button"
          class="rounded-lg bg-inkbtn px-4 py-2 text-sm font-medium text-inkbtn-ink hover:bg-inkbtn-hover"
          @click="resolve('IMPORT')"
        >
{{ t('Importar mesmo assim') }} </button>
      </div>
    </div>
  </div>
</template>
