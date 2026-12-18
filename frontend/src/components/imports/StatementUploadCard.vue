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
  <div class="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4">
    <div>
      <h2 class="text-base font-semibold text-slate-900">Carregar extrato</h2>
      <p class="text-xs text-slate-500 mt-1">
        Ficheiros .csv, .xls ou .xlsx até 5 MB. O extrato é processado apenas neste computador;
        movimentos suspeitos de duplicação vão para a quarentena abaixo.
      </p>
    </div>

    <div v-if="localError" class="rounded-lg bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">
      {{ localError }}
    </div>

    <div class="flex flex-col sm:flex-row gap-3 sm:items-end">
      <label class="flex flex-col gap-1 text-xs font-medium text-slate-600">
        Conta
        <select
          v-model="selectedAccountId"
          class="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          :disabled="uploading || importableAccounts.length === 0"
        >
          <option v-for="acc in importableAccounts" :key="acc.id" :value="acc.id">
            {{ acc.name }}
          </option>
        </select>
      </label>

      <label class="flex flex-col gap-1 text-xs font-medium text-slate-600 flex-1">
        Ficheiro do extrato
        <input
          type="file"
          accept=".csv,.xls,.xlsx"
          class="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-xs file:font-medium file:text-slate-700"
          :disabled="uploading"
          @change="onFileChange"
        />
      </label>

      <button
        type="button"
        class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed"
        :disabled="!canUpload"
        @click="submitUpload"
      >
        {{ uploading ? 'A importar…' : 'Importar' }}
      </button>
    </div>

    <p v-if="importableAccounts.length === 0" class="text-xs text-amber-700">
      Não há contas com importação automática configurada (Santander/Revolut).
    </p>

    <div
      v-if="lastSummary"
      class="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800"
    >
      Importação concluída: {{ lastSummary.importedCount }} importados,
      {{ lastSummary.quarantinedCount }} em quarentena,
      {{ lastSummary.skippedAlreadyInQuarantine }} já conhecidos,
      {{ lastSummary.ignoredLinesInFile }} linhas ignoradas
      ({{ lastSummary.totalParsed }} movimentos lidos).
    </div>
  </div>
</template>
