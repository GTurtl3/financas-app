<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { computed, watch } from 'vue';
import { Sparkles, Link2, CheckCheck } from 'lucide-vue-next';
import { formatCents, formatDatePt, maskSensitiveText } from '../../utils/formatters.js';
import { backendTextList } from '../../utils/backendText.js';
import UiButton from '../ui/UiButton.vue';
import UiCheckbox from '../ui/UiCheckbox.vue';
import UiCard from '../ui/UiCard.vue';
import { useBatchSelection } from '../../composables/useBatchSelection.js';

// Props & Emits
const props = defineProps({
  suggestions: { type: Array, default: () => [] },
  busy: { type: Boolean, default: false }
});
const emit = defineEmits(['accept', 'accept-bulk']);

// Seleção em lote uniforme (design system): todas/nenhuma/toggle,
// contagem = itens realmente processados; sucesso limpa (watch abaixo).
const { selected, selectedItems, selectedCount, toggle, selectAll, selectNone, clear } =
  useBatchSelection(() => props.suggestions);
const selectedIds = computed(() => selectedItems.value.map((tx) => tx.id));
const allSelected = computed(() =>
  props.suggestions.length > 0 && selectedCount.value === props.suggestions.length
);
function toggleSelectAll() {
  if (allSelected.value) selectNone(); else selectAll();
}
function handleBulkAccept() {
  if (props.busy || selectedIds.value.length === 0) return;
  emit('accept-bulk', [...selectedIds.value]);
}
watch(() => props.suggestions, () => { clear(); });
</script>

<template>
  <UiCard as="div" :padded="false" v-if="suggestions.length > 0" class="border-accent-line bg-accent-soft p-4 space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2 text-sm font-semibold text-accent">
        <Sparkles class="w-4 h-4 text-accent" />
{{ t('Sugestões Automáticas nos Extratos ({0})', [suggestions.length]) }}
      </div>

      <div class="flex items-center gap-2">
        <UiButton
          class="rounded-lg border border-accent-line bg-surface px-2.5 py-1 text-xs font-medium text-accent hover:bg-accent-soft"
          :disabled="busy" @click="toggleSelectAll"
        >
          {{ allSelected ? t('Limpar Seleção') : t('Selecionar Todos') }}
        </UiButton>

        <UiButton variant="primary"
         
          :disabled="busy || selectedIds.length === 0" :loading="busy"
          class="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink hover:bg-primary-hover"
          @click="handleBulkAccept"
        >
          <CheckCheck class="w-3.5 h-3.5" />
{{ busy ? t('A associar…') : t('Associar Selecionados ({0})', [selectedIds.length]) }}
        </UiButton>
      </div>
    </div>

    <div class="space-y-2">
      <UiCard as="div" :padded="false"
        v-for="tx in suggestions"
        :key="tx.id"
        class="border-accent-line p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
      >
        <div class="flex items-start gap-2.5 min-w-0">
          <UiCheckbox
             
              :model-value="selected.has(tx.id)"
              :disabled="busy"
              :aria-label="t('Selecionar sugestão {0}', [maskSensitiveText(tx.description)])"
             
              @change="(checked) => toggle(tx, checked)" class="flex min-w-11 items-start justify-center"></UiCheckbox>
          <div class="min-w-0">
            <div class="flex items-center gap-2 text-sm">
              <span class="font-medium text-ink truncate">{{ maskSensitiveText(tx.description) }}</span>
              <span class="font-bold whitespace-nowrap" :class="tx.amount >= 0 ? 'text-positive' : 'text-negative'">
                {{ formatCents(tx.amount) }}
              </span>
            </div>
            <p class="text-xs text-muted mt-0.5">
              {{ formatDatePt(tx.date) }} · {{ maskSensitiveText(tx.account_name) }} · {{ backendTextList(tx.match_reasons) }}
            </p>
          </div>
        </div>

        <UiButton variant="primary"
         
          class="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink hover:bg-accent-hover shrink-0"
          :disabled="busy" :aria-label="t('Associar acerto {0}', [maskSensitiveText(tx.description)])" @click="emit('accept', tx)"
        >
          <Link2 class="w-3.5 h-3.5" />
{{ t('Associar Acerto') }} </UiButton>
      </UiCard>
    </div>
  </UiCard>
</template>