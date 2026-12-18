<script setup>
// Imports
import { computed, ref, watch } from 'vue';

// Props & Emits
const props = defineProps({
  accounts: { type: Array, default: () => [] },
  uploading: { type: Boolean, default: false },
  lastSummary: { type: Object, default: null }
});

const emit = defineEmits(['upload']);

// Variables
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
const selectedAccountId = ref('');
const selectedFile = ref(null);
const localError = ref('');

// Computed
const importableAccounts = computed(() =>
  props.accounts.filter((account) => account.parser_type && account.parser_type !== 'MANUAL')
);

const canUpload = computed(
  () => Boolean(selectedAccountId.value && selectedFile.value) && !props.uploading
);

// Helper Methods
function onFileChange(event) {
  localError.value = '';
  const file = event.target.files?.[0] || null;
  if (file && file.size > MAX_FILE_SIZE_BYTES) {
    selectedFile.value = null;
    localError.value = 'O ficheiro excede o limite máximo de 5 MB.';
    event.target.value = '';
    return;
  }
  selectedFile.value = file;
}

function submitUpload() {
  if (!canUpload.value) return;
  emit('upload', { accountId: Number(selectedAccountId.value), file: selectedFile.value });
}

// Lifecycle
watch(
  importableAccounts,
  (accounts) => {
    if (!selectedAccountId.value && accounts.length > 0) {
      selectedAccountId.value = accounts[0].id;
    }
  },
  { immediate: true }
);
</script>

<template>
  <div class="bg-surface rounded-xl border border-line shadow-sm p-5 space-y-4">
    <div>
      <h2 class="text-base font-semibold text-ink">Carregar extrato</h2>
      <p class="text-xs text-muted mt-1">
        Ficheiros .csv, .xls ou .xlsx até 5 MB. O extrato é processado apenas neste computador;
        movimentos suspeitos de duplicação vão para a quarentena abaixo.
      </p>
    </div>

    <div v-if="localError" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-sm text-negative">
      {{ localError }}
    </div>

    <div class="flex flex-col sm:flex-row gap-3 sm:items-end">
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">
        Conta
        <select
          v-model="selectedAccountId"
          class="rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink"
          :disabled="uploading || importableAccounts.length === 0"
        >
          <option v-for="acc in importableAccounts" :key="acc.id" :value="acc.id">
            {{ acc.name }}
          </option>
        </select>
      </label>

      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2 flex-1">
        Ficheiro do extrato
        <input
          type="file"
          accept=".csv,.xls,.xlsx"
          class="rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-sm text-ink file:mr-3 file:rounded-md file:border-0 file:bg-surface-2 file:px-3 file:py-1 file:text-xs file:font-medium file:text-ink-2"
          :disabled="uploading"
          @change="onFileChange"
        />
      </label>

      <button
        type="button"
        class="rounded-lg bg-inkbtn px-4 py-2 text-sm font-medium text-inkbtn-ink hover:bg-inkbtn-hover disabled:opacity-50 disabled:cursor-not-allowed"
        :disabled="!canUpload"
        @click="submitUpload"
      >
        {{ uploading ? 'A importar…' : 'Importar' }}
      </button>
    </div>

    <p v-if="importableAccounts.length === 0" class="text-xs text-warning-ink">
      Não há contas com importação automática configurada (Santander/Revolut).
    </p>

    <div
      v-if="lastSummary"
      class="rounded-lg bg-positive-soft border border-positive-line p-3 text-sm text-positive-strong"
    >
      Importação concluída: {{ lastSummary.importedCount }} importados,
      {{ lastSummary.quarantinedCount }} em quarentena,
      {{ lastSummary.skippedAlreadyInQuarantine }} já conhecidos,
      {{ lastSummary.ignoredLinesInFile }} linhas ignoradas
      ({{ lastSummary.totalParsed }} movimentos lidos).
      <p v-if="lastSummary.balance_check" class="mt-1">
        <template v-if="lastSummary.balance_check.matches">
          Saldo do extrato confere com o saldo da conta.
        </template>
        <template v-else>
          Atenção: saldo do extrato difere do saldo da conta em
          {{ (lastSummary.balance_check.difference / 100).toFixed(2) }} €
          (pode faltar histórico ou saldo inicial).
        </template>
      </p>
    </div>
  </div>
</template>
