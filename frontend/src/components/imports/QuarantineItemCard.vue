<script setup>
// Imports
import { computed, ref } from 'vue';
import { formatCents, formatDatePt, getTransactionTypeMeta } from '../../utils/formatters.js';

// Props & Emits
const props = defineProps({
  item: { type: Object, required: true },
  categories: { type: Array, default: () => [] }
});

const emit = defineEmits(['resolve']);

// Variables
const TYPES = ['EXPENSE', 'INCOME', 'TRANSFER', 'REFUND', 'DEBT_SETTLEMENT'];
const selectedCategoryId = ref(props.item.suggested_category_id ?? '');
const selectedType = ref(props.item.suggested_type || 'EXPENSE');

// Computed
const reasonLabel = computed(() =>
  props.item.reason === 'EXACT_HASH'
    ? 'Duplicado exato de um movimento já importado'
    : 'Movimento muito semelhante a um já importado (±2 dias)'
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
  <div class="bg-white rounded-xl border border-amber-200 shadow-sm p-5 space-y-4">
    <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
      <div class="min-w-0">
        <p class="text-sm font-semibold text-slate-900">{{ item.description }}</p>
        <p class="text-xs text-slate-500 mt-1">
          {{ formatDatePt(item.date) }} · {{ item.account_name }} · {{ reasonLabel }}
        </p>
      </div>
      <p
        class="text-base font-semibold whitespace-nowrap"
        :class="item.amount >= 0 ? 'text-emerald-600' : 'text-slate-900'"
      >
        {{ formatCents(item.amount) }}
      </p>
    </div>

    <div
      v-if="hasMatch"
      class="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600"
    >
      <span class="font-medium text-slate-700">Já existe:</span>
      {{ item.matched_description }} · {{ formatDatePt(item.matched_date) }} ·
      {{ formatCents(item.matched_amount) }}
    </div>

    <div class="flex flex-col lg:flex-row lg:items-end gap-3">
      <label class="flex flex-col gap-1 text-xs font-medium text-slate-600">
        Categoria ao importar
        <select
          v-model="selectedCategoryId"
          class="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
        >
          <option value="">Sem categoria</option>
          <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
        </select>
      </label>

      <label class="flex flex-col gap-1 text-xs font-medium text-slate-600">
        Tipo ao importar
        <select
          v-model="selectedType"
          class="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
        >
          <option v-for="type in TYPES" :key="type" :value="type">
            {{ getTransactionTypeMeta(type).label }}
          </option>
        </select>
      </label>

      <div class="flex items-center gap-2 lg:ml-auto">
        <button
          type="button"
          class="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
          @click="resolve('IGNORE')"
        >
          Ignorar (duplicado)
        </button>
        <button
          type="button"
          class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          @click="resolve('IMPORT')"
        >
          Importar mesmo assim
        </button>
      </div>
    </div>
  </div>
</template>
