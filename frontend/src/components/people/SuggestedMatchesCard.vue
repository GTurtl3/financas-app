<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { computed, ref, watch } from 'vue';
import { Sparkles, Link2, CheckCheck } from 'lucide-vue-next';
import { formatCents, formatDatePt } from '../../utils/formatters.js';
import { backendTextList } from '../../utils/backendText.js';

// Props & Emits
const props = defineProps({
  suggestions: { type: Array, default: () => [] },
  busy: { type: Boolean, default: false }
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
  if (props.busy || selectedIds.value.length === 0) return;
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
{{ t('Sugestões Automáticas nos Extratos ({0})', [suggestions.length]) }}
      </div>

      <div class="flex items-center gap-2">
        <button
          type="button"
          class="rounded-lg border border-accent-line bg-surface px-2.5 py-1 text-xs font-medium text-accent hover:bg-accent-soft"
          :disabled="busy" @click="toggleSelectAll"
        >
          {{ allSelected ? t('Limpar Seleção') : t('Selecionar Todos') }}
        </button>

        <button
          type="button"
          :disabled="busy || selectedIds.length === 0"
          class="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink hover:bg-primary-hover"
          @click="handleBulkAccept"
        >
          <CheckCheck class="w-3.5 h-3.5" />
{{ busy ? t('A associar…') : t('Associar Selecionados ({0})', [selectedIds.length]) }}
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
          <label class="flex min-h-11 min-w-11 items-start justify-center">
            <input
              type="checkbox"
              :checked="selectedIds.includes(tx.id)"
              :disabled="busy"
              :aria-label="t('Selecionar sugestão {0}', [tx.description])"
              class="mt-1 h-5 w-5 rounded border-line-strong text-positive focus:ring-focus"
              @change="toggleRow(tx.id)"
            />
          </label>
          <div class="min-w-0">
            <div class="flex items-center gap-2 text-sm">
              <span class="font-medium text-ink truncate">{{ tx.description }}</span>
              <span class="font-bold whitespace-nowrap" :class="tx.amount >= 0 ? 'text-positive' : 'text-negative'">
                {{ formatCents(tx.amount) }}
              </span>
            </div>
            <p class="text-xs text-muted mt-0.5">
              {{ formatDatePt(tx.date) }} · {{ tx.account_name }} · {{ backendTextList(tx.match_reasons) }}
            </p>
          </div>
        </div>

        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink hover:bg-accent-hover shrink-0"
          :disabled="busy" :aria-label="t('Associar acerto {0}', [tx.description])" @click="emit('accept', tx)"
        >
          <Link2 class="w-3.5 h-3.5" />
{{ t('Associar Acerto') }} </button>
      </div>
    </div>
  </div>
</template>