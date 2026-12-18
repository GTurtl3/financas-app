<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { computed, ref, watch } from 'vue';
import { Sparkles, Link2, CheckCheck } from 'lucide-vue-next';
import { formatCents, formatDatePt } from '../../utils/formatters.js';

// Props & Emits
const props = defineProps({
  suggestions: { type: Array, default: () => [] }
});
const emit = defineEmits(['accept', 'accept-bulk']);

// Variables
const selectedIds = ref([]);

const allSelected = computed(() =>
  props.suggestions.length > 0 && props.suggestions.every((tx) => selectedIds.value.includes(tx.id))
);

// Helper Methods
function toggleSelectAll() {
  if (allSelected.value) {
    selectedIds.value = [];
  } else {
    selectedIds.value = props.suggestions.map((tx) => tx.id);
  }
}

function toggleRow(txId) {
  if (selectedIds.value.includes(txId)) {
    selectedIds.value = selectedIds.value.filter((id) => id !== txId);
  } else {
    selectedIds.value = [...selectedIds.value, txId];
  }
}

// Main Logic
function handleBulkAccept() {
  if (selectedIds.value.length === 0) return;
  emit('accept-bulk', [...selectedIds.value]);
}

// Lifecycle
watch(() => props.suggestions, () => {
  selectedIds.value = [];
});
</script>

<template>
  <div v-if="suggestions.length > 0" class="rounded-xl border border-accent-line bg-accent-soft p-4 space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2 text-sm font-semibold text-accent">
        <Sparkles class="w-4 h-4 text-accent" />
{{ t('Sugestões Automáticas nos Extratos (') }}{{ suggestions.length }})
      </div>

      <div class="flex items-center gap-2">
        <button
          type="button"
          class="rounded-lg border border-accent-line bg-surface px-2.5 py-1 text-xs font-medium text-accent hover:bg-accent-soft"
          @click="toggleSelectAll"
        >
          {{ allSelected ? t('Limpar Seleção') : t('Selecionar Todos') }}
        </button>

        <button
          type="button"
          :disabled="selectedIds.length === 0"
          class="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink hover:bg-primary-hover disabled:opacity-40"
          @click="handleBulkAccept"
        >
          <CheckCheck class="w-3.5 h-3.5" />
{{ t('Associar Selecionados (') }}{{ selectedIds.length }})
        </button>
      </div>
    </div>

    <div class="space-y-2">
      <div
        v-for="tx in suggestions"
        :key="tx.id"
        class="bg-surface rounded-lg border border-accent-line p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
      >
        <div class="flex items-start gap-2.5 min-w-0">
          <input
            type="checkbox"
            :checked="selectedIds.includes(tx.id)"
            class="mt-1 rounded border-line-strong text-positive focus:ring-focus"
            @change="toggleRow(tx.id)"
          />
          <div class="min-w-0">
            <div class="flex items-center gap-2 text-sm">
              <span class="font-medium text-ink truncate">{{ tx.description }}</span>
              <span class="font-bold whitespace-nowrap" :class="tx.amount >= 0 ? 'text-positive' : 'text-negative'">
                {{ formatCents(tx.amount) }}
              </span>
            </div>
            <p class="text-xs text-muted mt-0.5">
              {{ formatDatePt(tx.date) }} · {{ tx.account_name }} · {{ tx.match_reasons.join(' · ') }}
            </p>
          </div>
        </div>

        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink hover:bg-accent-hover shrink-0"
          @click="emit('accept', tx)"
        >
          <Link2 class="w-3.5 h-3.5" />
{{ t('Associar Acerto') }} </button>
      </div>
    </div>
  </div>
</template>