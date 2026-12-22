<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { useModalFocus } from '../../composables/useModalFocus.js';
import { computed, ref, watch } from 'vue';
import { Link2, Search } from 'lucide-vue-next';
import { transactionService } from '../../services/transactionService.js';
import { formatCents, formatDatePt } from '../../utils/formatters.js';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  submitError: { type: String, default: '' },
  transaction: { type: Object, default: null }
});
const emit = defineEmits(['close', 'save']);
const { dialogRef, titleId } = useModalFocus(() => props.open && Boolean(props.transaction), () => { if (!props.busy) emit('close'); });

// Variables
const mode = ref('TRANSFER');
const searchTerm = ref('');
const candidates = ref([]);
const selectedTargetId = ref(null);
const loading = ref(false);
const errorMessage = ref('');

const sortedCandidates = computed(() => {
  if (!props.transaction) return [];
  const sourceAbs = Math.abs(props.transaction.amount);
  const sourceSign = Math.sign(props.transaction.amount);

  return candidates.value
    .filter((c) => c.id !== props.transaction.id)
    .sort((a, b) => {
      const aExactOpposite = Math.abs(a.amount) === sourceAbs && Math.sign(a.amount) !== sourceSign ? 1 : 0;
      const bExactOpposite = Math.abs(b.amount) === sourceAbs && Math.sign(b.amount) !== sourceSign ? 1 : 0;
      if (aExactOpposite !== bExactOpposite) return bExactOpposite - aExactOpposite;
      return b.date.localeCompare(a.date);
    });
});

// Helper Methods
function isExactOppositeMatch(candidate) {
  if (!props.transaction) return false;
  return (
    Math.abs(candidate.amount) === Math.abs(props.transaction.amount) &&
    Math.sign(candidate.amount) !== Math.sign(props.transaction.amount)
  );
}

async function fetchCandidates() {
  loading.value = true;
  errorMessage.value = '';
  try {
    const res = await transactionService.getAll({
      search: searchTerm.value.trim(),
      limit: 50
    });
    candidates.value = res.items;
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    loading.value = false;
  }
}

function resetModal() {
  mode.value = props.transaction?.type === 'REFUND' ? 'REFUND' : 'TRANSFER';
  searchTerm.value = '';
  selectedTargetId.value = null;
  errorMessage.value = '';
  fetchCandidates();
}

// Main Logic
function handleSubmit() {
  if (props.busy) return;
  errorMessage.value = '';
  if (!props.transaction || !selectedTargetId.value) {
    errorMessage.value = t('Seleciona o segundo movimento para ligar.');
    return;
  }

  const target = candidates.value.find((c) => c.id === selectedTargetId.value);
  if (mode.value === 'REFUND' && target && Math.sign(target.amount) === Math.sign(props.transaction.amount)) {
    errorMessage.value = t('Para ligar um reembolso, um movimento deve ser negativo (despesa) e o outro positivo (reembolso).');
    return;
  }

  emit('save', {
    transaction_a_id: props.transaction.id,
    transaction_b_id: selectedTargetId.value,
    mode: mode.value
  });
}

// Lifecycle
watch(() => props.open, (isOpen) => {
  if (isOpen) resetModal();
});
</script>

<template>
  <div v-if="open && transaction" class="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 p-4" ref="dialogRef" tabindex="-1" role="dialog" aria-modal="true" :aria-busy="busy" :aria-labelledby="titleId">
    <div class="w-full max-w-xl rounded-2xl bg-surface p-6 shadow-xl space-y-4 max-h-[90dvh] flex flex-col">
      <div class="flex items-center justify-between">
        <div>
          <h2 class="text-lg font-bold text-ink" :id="titleId">{{ t('Ligar Par de Movimentos') }}</h2>
          <p class="text-xs text-muted mt-0.5">
{{ t('Associa dois movimentos existentes como Transferência Interna ou Despesa ↔ Reembolso.') }} </p>
        </div>
        <button type="button" class="btn-icon -mr-2 -mt-2 text-lg leading-none" :aria-label="t('Fechar')" :disabled="busy" @click="emit('close')">✕</button>
      </div>

      <!-- Movimento Principal -->
      <div class="rounded-xl bg-surface-2 border border-line p-3 text-sm flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-xs font-semibold uppercase text-muted">{{ t('Movimento Selecionado') }}</p>
          <p class="font-medium text-ink truncate">{{ transaction.description }}</p>
          <p class="text-xs text-muted">{{ formatDatePt(transaction.date) }} · {{ transaction.account_name }}</p>
        </div>
        <span class="font-bold whitespace-nowrap" :class="transaction.amount >= 0 ? 'text-positive' : 'text-ink'">
          {{ formatCents(transaction.amount) }}
        </span>
      </div>

      <!-- Modo de Ligação -->
      <div class="grid grid-cols-2 gap-2">
        <button
          type="button"
          class="rounded-lg border px-3 py-2 text-xs font-semibold transition-colors"
          :class="mode === 'TRANSFER'
            ? 'bg-inkbtn text-inkbtn-ink border-ink'
            : 'bg-surface text-ink-2 border-line-strong'"
          :disabled="busy" :aria-pressed="mode === 'TRANSFER'" @click="mode = 'TRANSFER'"
        >
{{ t('Transferência Interna (Santander ↔ Revolut)') }} </button>
        <button
          type="button"
          class="rounded-lg border px-3 py-2 text-xs font-semibold transition-colors"
          :class="mode === 'REFUND'
            ? 'bg-info text-info-solid-ink border-info'
            : 'bg-surface text-ink-2 border-line-strong'"
          :disabled="busy" :aria-pressed="mode === 'REFUND'" @click="mode = 'REFUND'"
        >
{{ t('Despesa ↔ Reembolso') }} </button>
      </div>

      <div v-if="errorMessage || submitError" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-xs text-negative" role="alert">
        {{ errorMessage || submitError }}
      </div>

      <!-- Pesquisa do Segundo Movimento -->
      <div class="flex gap-2">
        <input :aria-label="t('Pesquisar segundo movimento')"
          v-model="searchTerm"
          type="text"
          :placeholder="t('Pesquisar segundo movimento...')"
          class="flex-1 rounded-lg border border-line-strong px-3 py-2 text-sm focus:border-primary"
          :disabled="busy" @keyup.enter="fetchCandidates"
        />
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg bg-inkbtn px-3.5 py-2 text-xs font-medium text-inkbtn-ink hover:bg-inkbtn-hover"
          :disabled="busy" @click="fetchCandidates"
        >
          <Search class="w-3.5 h-3.5" />
{{ t('Procurar') }} </button>
      </div>

      <!-- Lista de Candidatos -->
      <div class="flex-1 min-h-[180px] max-h-60 overflow-y-auto border border-line rounded-xl divide-y divide-line">
        <div v-if="loading" class="p-4 text-xs text-muted text-center">{{ t('A carregar movimentos...') }}</div>
        <div v-else-if="sortedCandidates.length === 0" class="p-4 text-xs text-muted text-center">
{{ t('Nenhum movimento encontrado.') }} </div>

        <button
          v-for="cand in sortedCandidates"
          :key="cand.id"
          type="button"
          class="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 text-xs transition-colors"
          :class="selectedTargetId === cand.id ? 'bg-positive-soft' : 'hover:bg-surface-2'"
          :disabled="busy" @click="selectedTargetId = cand.id"
        >
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <span class="font-medium text-ink truncate">{{ cand.description }}</span>
              <span
                v-if="isExactOppositeMatch(cand)"
                class="px-1.5 py-0.5 rounded bg-positive-soft text-positive-strong text-xs font-semibold shrink-0"
              >
{{ t('Valor exato') }} </span>
            </div>
            <p class="text-muted mt-0.5">{{ formatDatePt(cand.date) }} · {{ cand.account_name }}</p>
          </div>

          <span class="font-bold whitespace-nowrap" :class="cand.amount >= 0 ? 'text-positive' : 'text-ink'">
            {{ formatCents(cand.amount) }}
          </span>
        </button>
      </div>

      <div class="flex justify-end gap-2 pt-1">
        <button type="button" class="rounded-lg border border-line-strong px-4 py-2 text-sm text-ink-2" :disabled="busy" @click="emit('close')">
{{ t('Cancelar') }} </button>
        <button
          type="button"
          :disabled="busy || !selectedTargetId"
          class="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover"
          @click="handleSubmit"
        >
          <Link2 class="w-4 h-4" />
{{ busy ? t('A guardar...') : t('Confirmar Ligação') }} </button>
      </div>
    </div>
  </div>
</template>