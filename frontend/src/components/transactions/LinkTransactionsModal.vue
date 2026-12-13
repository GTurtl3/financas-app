<script setup>
// Imports
import { computed, ref, watch } from 'vue';
import { Link2, Search } from 'lucide-vue-next';
import { transactionService } from '../../services/transactionService.js';
import { formatCents, formatDatePt } from '../../utils/formatters.js';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  transaction: { type: Object, default: null }
});
const emit = defineEmits(['close', 'save']);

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
  errorMessage.value = '';
  if (!props.transaction || !selectedTargetId.value) {
    errorMessage.value = 'Seleciona o segundo movimento para ligar.';
    return;
  }

  const target = candidates.value.find((c) => c.id === selectedTargetId.value);
  if (mode.value === 'REFUND' && target && Math.sign(target.amount) === Math.sign(props.transaction.amount)) {
    errorMessage.value = 'Para ligar um reembolso, um movimento deve ser negativo (despesa) e o outro positivo (reembolso).';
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
  <div v-if="open && transaction" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
    <div class="w-full max-w-xl rounded-2xl bg-white p-6 shadow-xl space-y-4 max-h-[90vh] flex flex-col">
      <div class="flex items-center justify-between">
        <div>
          <h2 class="text-lg font-bold text-slate-900">Ligar Par de Movimentos</h2>
          <p class="text-xs text-slate-500 mt-0.5">
            Associa dois movimentos existentes como Transferência Interna ou Despesa ↔ Reembolso.
          </p>
        </div>
        <button type="button" class="text-slate-400 hover:text-slate-600" @click="emit('close')">✕</button>
      </div>

      <!-- Movimento Principal -->
      <div class="rounded-xl bg-slate-50 border border-slate-200 p-3 text-sm flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-[11px] font-semibold uppercase text-slate-500">Movimento Selecionado</p>
          <p class="font-medium text-slate-900 truncate">{{ transaction.description }}</p>
          <p class="text-xs text-slate-500">{{ formatDatePt(transaction.date) }} · {{ transaction.account_name }}</p>
        </div>
        <span class="font-bold whitespace-nowrap" :class="transaction.amount >= 0 ? 'text-emerald-600' : 'text-slate-900'">
          {{ formatCents(transaction.amount) }}
        </span>
      </div>

      <!-- Modo de Ligação -->
      <div class="grid grid-cols-2 gap-2">
        <button
          type="button"
          class="rounded-lg border px-3 py-2 text-xs font-semibold transition-colors"
          :class="mode === 'TRANSFER'
            ? 'bg-slate-900 text-white border-slate-900'
            : 'bg-white text-slate-700 border-slate-300'"
          @click="mode = 'TRANSFER'"
        >
          Transferência Interna (Santander ↔ Revolut)
        </button>
        <button
          type="button"
          class="rounded-lg border px-3 py-2 text-xs font-semibold transition-colors"
          :class="mode === 'REFUND'
            ? 'bg-sky-600 text-white border-sky-600'
            : 'bg-white text-slate-700 border-slate-300'"
          @click="mode = 'REFUND'"
        >
          Despesa ↔ Reembolso
        </button>
      </div>

      <div v-if="errorMessage" class="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700">
        {{ errorMessage }}
      </div>

      <!-- Pesquisa do Segundo Movimento -->
      <div class="flex gap-2">
        <input
          v-model="searchTerm"
          type="text"
          placeholder="Pesquisar segundo movimento..."
          class="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
          @keyup.enter="fetchCandidates"
        />
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
          @click="fetchCandidates"
        >
          <Search class="w-3.5 h-3.5" />
          Procurar
        </button>
      </div>

      <!-- Lista de Candidatos -->
      <div class="flex-1 min-h-[180px] max-h-60 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
        <div v-if="loading" class="p-4 text-xs text-slate-500 text-center">A carregar movimentos...</div>
        <div v-else-if="sortedCandidates.length === 0" class="p-4 text-xs text-slate-500 text-center">
          Nenhum movimento encontrado.
        </div>

        <button
          v-for="cand in sortedCandidates"
          :key="cand.id"
          type="button"
          class="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 text-xs transition-colors"
          :class="selectedTargetId === cand.id ? 'bg-emerald-50' : 'hover:bg-slate-50'"
          @click="selectedTargetId = cand.id"
        >
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <span class="font-medium text-slate-900 truncate">{{ cand.description }}</span>
              <span
                v-if="isExactOppositeMatch(cand)"
                class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold shrink-0"
              >
                Valor exato
              </span>
            </div>
            <p class="text-slate-500 mt-0.5">{{ formatDatePt(cand.date) }} · {{ cand.account_name }}</p>
          </div>

          <span class="font-bold whitespace-nowrap" :class="cand.amount >= 0 ? 'text-emerald-600' : 'text-slate-900'">
            {{ formatCents(cand.amount) }}
          </span>
        </button>
      </div>

      <div class="flex justify-end gap-2 pt-1">
        <button type="button" class="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700" @click="emit('close')">
          Cancelar
        </button>
        <button
          type="button"
          :disabled="!selectedTargetId"
          class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          @click="handleSubmit"
        >
          <Link2 class="w-4 h-4" />
          Confirmar Ligação
        </button>
      </div>
    </div>
  </div>
</template>