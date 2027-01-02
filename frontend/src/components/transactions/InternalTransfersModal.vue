<script setup>
// Imports
import { computed, onMounted, ref } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { transactionService } from '../../services/transactionService.js';
import { undoWithForce } from '../../services/undoWithForce.js';
import { useBatchSelection } from '../../composables/useBatchSelection.js';
import { formatDatePt, formatLocaleNumber, formatSignedCents, maskSensitiveText } from '../../utils/formatters.js';
import UiModal from '../ui/UiModal.vue';
import UiBatchList from '../ui/UiBatchList.vue';
import UiBadge from '../ui/UiBadge.vue';
import UiAlert from '../ui/UiAlert.vue';
import UiButton from '../ui/UiButton.vue';
import { confirmDialog } from '../../services/confirmDialog.js';

const { t } = useI18n();
const emit = defineEmits(['close', 'success', 'error', 'refresh']);

// Variables
const pairs = ref([]);
const skippedAmbiguous = ref(0);
const loading = ref(true);
const error = ref('');
const linking = ref(false);
const lastBatchId = ref(null);
const pairKey = (pair) => `${pair.out_transaction.id}:${pair.in_transaction.id}`;
const selection = useBatchSelection(pairs, pairKey);
const thresholds = computed(() => [0.8, 0.85, 0.95].map((value) => ({
  value,
  label: t('≥{0}%', [formatLocaleNumber(value * 100, 0)]),
  count: pairs.value.filter((pair) => pair.confidence >= value).length
})));

// Main Logic
async function loadPairs() {
  loading.value = true;
  error.value = '';
  try {
    const res = await transactionService.previewInternalTransfers();
    pairs.value = res.pairs || [];
    skippedAmbiguous.value = res.skipped_ambiguous || 0;
    selection.selectWhere((pair) => pair.confidence >= 0.95);
  } catch (err) {
    error.value = err.message;
  } finally {
    loading.value = false;
  }
}

async function linkSelected() {
  const chosen = selection.selectedItems.value;
  if (!chosen.length || linking.value) return;
  const total = chosen.reduce((sum, pair) => sum + pair.amount, 0);
  if (!await confirmDialog(t('Ligar {0} par(es) como transferências internas ({1})? Deixam de contar como entradas/despesas. Podes desfazer.', [chosen.length, formatSignedCents(total)]))) return;
  linking.value = true;
  try {
    const res = await transactionService.autoLinkTransfers(
      chosen.map((pair) => [pair.out_transaction.id, pair.in_transaction.id])
    );
    lastBatchId.value = res.batch_id;
    emit('success', t('Foram emparelhados {0} par(es) de transferências internas.', [res.linkedPairsCount]));
    emit('refresh');
    await loadPairs();
  } catch (err) {
    emit('error', err.message);
    await loadPairs();
  } finally {
    linking.value = false;
  }
}

async function undoLast() {
  if (!lastBatchId.value) return;
  try {
    await undoWithForce((force) => transactionService.autoLinkUndo(lastBatchId.value, force));
    lastBatchId.value = null;
    emit('success', t('Ligação de transferências desfeita.'));
    emit('refresh');
    await loadPairs();
  } catch (err) {
    emit('error', err.message);
  }
}

onMounted(loadPairs);
</script>

<template>
  <UiModal open size="lg" :busy="linking" :title="t('Transferências internas')" @close="emit('close')">
    <p class="text-sm text-muted">
      {{ t('Pares prováveis entre contas tuas: mesmo valor, sinais opostos, ±2 dias e pista de transferência. Ligados, deixam de contar como entradas/despesas.') }}
      {{ t('Precisa de movimentos importados em 2 contas tuas: um canal sozinho (PayPal/Revolut) não cria par.') }}
    </p>
    <UiAlert v-if="skippedAmbiguous" variant="warning" class="mt-3"
      :message="t('{0} movimento(s) ambíguos ficaram de fora para ligares manualmente.', [skippedAmbiguous])" />
    <UiBatchList class="mt-4" :items="pairs" :key-fn="pairKey" :selected="selection.selected.value"
      :thresholds="thresholds" :busy="linking" :loading="loading" :error="error"
      :empty-title="t('Nenhum par provável de transferência interna.')"
      @toggle="(pair, checked) => selection.toggle(pair, checked)"
      @select-all="selection.selectAll()" @select-none="selection.selectNone()"
      @select-threshold="(value) => selection.selectWhere((pair) => pair.confidence >= value)"
      @retry="loadPairs">
      <template #actions>
        <UiButton variant="primary" :disabled="linking || selection.selectedCount.value === 0" @click="linkSelected">
          {{ t('Ligar selecionados ({0})', [selection.selectedCount.value]) }}
        </UiButton>
        <UiButton v-if="lastBatchId" variant="ghost" :disabled="linking" @click="undoLast">
          {{ t('Desfazer') }}
        </UiButton>
      </template>
      <template #item="{ item: pair }">
        <span class="flex flex-wrap items-center gap-2">
          <strong class="text-sm text-ink">{{ formatSignedCents(pair.amount) }}</strong>
          <UiBadge variant="info">{{ t('Confiança {0}%', [formatLocaleNumber(pair.confidence * 100, 0)]) }}</UiBadge>
          <span class="text-xs text-muted">{{ pair.days_diff === 0 ? t('mesmo dia') : t('{0} dia(s) de diferença', [pair.days_diff]) }}</span>
        </span>
        <span class="mt-1 block text-xs text-muted">
          {{ formatDatePt(pair.out_transaction.date) }} · {{ maskSensitiveText(pair.out_transaction.account_name) }} · {{ maskSensitiveText(pair.out_transaction.description) }}
        </span>
        <span class="block text-xs text-muted">
          {{ formatDatePt(pair.in_transaction.date) }} · {{ maskSensitiveText(pair.in_transaction.account_name) }} · {{ maskSensitiveText(pair.in_transaction.description) }}
        </span>
      </template>
    </UiBatchList>
  </UiModal>
</template>
