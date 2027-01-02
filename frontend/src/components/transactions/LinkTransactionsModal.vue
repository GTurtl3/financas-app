<script setup>
// Ligar par de movimentos em UiModal (Ui* do design system).
import { computed, ref, watch } from 'vue';
import { Link2, Search } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
import { transactionService } from '../../services/transactionService.js';
import { formatCents, formatDatePt, maskSensitiveText } from '../../utils/formatters.js';
import UiAlert from '../ui/UiAlert.vue';
import UiBadge from '../ui/UiBadge.vue';
import UiButton from '../ui/UiButton.vue';
import UiEmptyState from '../ui/UiEmptyState.vue';
import UiInput from '../ui/UiInput.vue';
import UiLoadingState from '../ui/UiLoadingState.vue';
import UiModal from '../ui/UiModal.vue';
const { t } = useI18n();

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  submitError: { type: String, default: '' },
  transaction: { type: Object, default: null }
});
const emit = defineEmits(['close', 'save']);
function requestClose() {
  if (!props.busy) emit('close');
}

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
  <UiModal :open="open && Boolean(transaction)" size="lg" :busy="busy" panel-class="flex flex-col"
    :title="t('Ligar Par de Movimentos')"
    :description="t('Associa dois movimentos existentes como Transferência Interna ou Despesa ↔ Reembolso.')"
    @close="requestClose">
    <div class="space-y-4">
      <!-- Movimento Principal -->
      <div v-if="transaction" class="rounded-xl bg-surface-2 border border-line p-3 text-sm flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-xs font-semibold uppercase text-muted">{{ t('Movimento Selecionado') }}</p>
          <p class="font-medium text-ink truncate">{{ maskSensitiveText(transaction.description) }}</p>
          <p class="text-xs text-muted">{{ formatDatePt(transaction.date) }} · {{ maskSensitiveText(transaction.account_name) }}</p>
        </div>
        <span class="font-bold whitespace-nowrap" :class="transaction.amount >= 0 ? 'text-positive' : 'text-ink'">
          {{ formatCents(transaction.amount) }}
        </span>
      </div>

      <!-- Modo de Ligação -->
      <div class="grid grid-cols-2 gap-2" role="group" :aria-label="t('Modo de ligação')">
        <UiButton class="px-3 py-2 text-xs transition-colors"
          :class="mode === 'TRANSFER' ? 'border-ink bg-inkbtn text-inkbtn-ink hover:bg-inkbtn' : ''"
          :disabled="busy" :aria-pressed="mode === 'TRANSFER'" @click="mode = 'TRANSFER'">
          {{ t('Transferência Interna (Santander ↔ Revolut)') }}
        </UiButton>
        <UiButton class="px-3 py-2 text-xs transition-colors"
          :class="mode === 'REFUND' ? 'border-info bg-info text-info-solid-ink hover:bg-info' : ''"
          :disabled="busy" :aria-pressed="mode === 'REFUND'" @click="mode = 'REFUND'">
          {{ t('Despesa ↔ Reembolso') }}
        </UiButton>
      </div>

      <UiAlert v-if="errorMessage || submitError" variant="error" class="rounded-lg p-3 text-xs">
        {{ errorMessage || submitError }}
      </UiAlert>

      <!-- Pesquisa do Segundo Movimento -->
      <div class="flex gap-2">
        <UiInput v-model="searchTerm" class="flex-1" type="search"
          :aria-label="t('Pesquisar segundo movimento')"
          :placeholder="t('Pesquisar segundo movimento...')"
          :disabled="busy" @keyup.enter="fetchCandidates" />
        <UiButton variant="dark" class="gap-1.5 px-3.5 py-2 text-xs font-medium"
          :disabled="busy" @click="fetchCandidates">
          <Search class="w-3.5 h-3.5" aria-hidden="true" />
          {{ t('Procurar') }}
        </UiButton>
      </div>

      <!-- Lista de Candidatos -->
      <div class="min-h-[180px] max-h-60 overflow-y-auto border border-line rounded-xl divide-y divide-line">
        <UiLoadingState v-if="loading" :label="t('A carregar movimentos...')" />
        <UiEmptyState v-else-if="sortedCandidates.length === 0" :title="t('Nenhum movimento encontrado.')" />
        <UiButton v-for="cand in sortedCandidates" :key="cand.id" variant="ghost"
          class="w-full justify-between gap-3 rounded-none px-3.5 py-2.5 text-left text-xs font-normal transition-colors"
          :class="selectedTargetId === cand.id ? 'bg-positive-soft hover:bg-positive-soft' : ''"
          :disabled="busy" :aria-pressed="selectedTargetId === cand.id"
          @click="selectedTargetId = cand.id">
          <span class="min-w-0">
            <span class="flex items-center gap-2">
              <span class="font-medium text-ink truncate">{{ maskSensitiveText(cand.description) }}</span>
              <UiBadge v-if="isExactOppositeMatch(cand)" variant="positive"
                class="shrink-0 rounded px-1.5 font-semibold">{{ t('Valor exato') }}</UiBadge>
            </span>
            <span class="block text-muted mt-0.5">{{ formatDatePt(cand.date) }} · {{ maskSensitiveText(cand.account_name) }}</span>
          </span>
          <span class="font-bold whitespace-nowrap" :class="cand.amount >= 0 ? 'text-positive' : 'text-ink'">
            {{ formatCents(cand.amount) }}
          </span>
        </UiButton>
      </div>

      <div class="flex justify-end gap-2 pt-1">
        <UiButton :disabled="busy" @click="requestClose">{{ t('Cancelar') }}</UiButton>
        <UiButton variant="primary" class="gap-1.5 font-medium"
          :disabled="busy || !selectedTargetId" :loading="busy" @click="handleSubmit">
          <Link2 class="w-4 h-4" aria-hidden="true" />
          {{ busy ? t('A guardar...') : t('Confirmar Ligação') }}
        </UiButton>
      </div>
    </div>
  </UiModal>
</template>
