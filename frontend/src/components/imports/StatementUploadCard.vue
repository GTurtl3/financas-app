<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { computed, onMounted, ref, watch } from 'vue';
import { importService } from '../../services/importService.js';
import { formatSignedCents } from '../../utils/formatters.js';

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
const preview = ref(null);
const previewing = ref(false);
const profiles = ref([]);
const selectedProfileId = ref('');
const saveProfileName = ref('');
const mapping = ref({});
const mappingFields = [
  { key: 'date', label: 'Coluna da data' },
  { key: 'description', label: 'Coluna da descrição' },
  { key: 'amount', label: 'Coluna do valor' },
  { key: 'balance', label: 'Coluna do saldo' },
  { key: 'debit', label: 'Coluna de débito' },
  { key: 'credit', label: 'Coluna de crédito' }
];

// Computed
const importableAccounts = computed(() => props.accounts.filter((account) => account.is_active !== 0));
const canUpload = computed(() => Boolean(selectedAccountId.value && selectedFile.value) && !props.uploading);

// Helper Methods
function onFileChange(event) {
  localError.value = '';
  preview.value = null;
  const file = event.target.files?.[0] || null;
  if (file && file.size > MAX_FILE_SIZE_BYTES) {
    selectedFile.value = null;
    localError.value = t('O ficheiro excede o limite máximo de 5 MB.');
    event.target.value = '';
    return;
  }
  selectedFile.value = file;
}

async function runPreview(withMapping = false) {
  if (!selectedFile.value) return;
  previewing.value = true;
  localError.value = '';
  try {
    preview.value = await importService.previewStatement(selectedFile.value, withMapping
      ? { mapping: mapping.value }
      : { profileId: selectedProfileId.value || null });
    mapping.value = { ...(preview.value.mapping || {}) };
  } catch (error) {
    localError.value = error.message;
  } finally {
    previewing.value = false;
  }
}

function submitUpload() {
  if (!canUpload.value) return;
  emit('upload', {
    accountId: Number(selectedAccountId.value),
    file: selectedFile.value,
    options: {
      mapping: preview.value ? mapping.value : null,
      profileId: selectedProfileId.value || null,
      saveProfileName: saveProfileName.value.trim() || null
    }
  });
}

// Lifecycle
watch(importableAccounts, (accounts) => {
  if (!selectedAccountId.value && accounts.length > 0) selectedAccountId.value = accounts[0].id;
}, { immediate: true });

onMounted(async () => {
  profiles.value = await importService.getProfiles().catch(() => []);
});
</script>

<template>
  <div class="bg-surface rounded-xl border border-line shadow-sm p-5 space-y-4">
    <div>
      <h2 class="text-base font-semibold text-ink">{{ t('Carregar extrato (qualquer banco)') }}</h2>
      <p class="text-xs text-muted mt-1">
{{ t('CSV/TSV, XLS/XLSX, OFX/QFX, QIF ou MT940 até 5 MB, processado apenas neste computador. PDF é só pré-visualização assistida. Movimentos suspeitos de duplicação vão para a quarentena.') }} </p>
    </div>

    <div v-if="localError" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-sm text-negative" role="alert">
      {{ localError }}
    </div>

    <div class="flex flex-col sm:flex-row gap-3 sm:items-end">
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">
{{ t('Conta') }} <select v-model="selectedAccountId" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" :disabled="uploading || importableAccounts.length === 0">
          <option v-for="acc in importableAccounts" :key="acc.id" :value="acc.id">{{ acc.name }} ({{ acc.currency || 'EUR' }})</option>
        </select>
      </label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">
{{ t('Perfil de importação') }} <select v-model="selectedProfileId" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" :disabled="uploading">
          <option value="">{{ t('Deteção automática') }}</option>
          <option v-for="profile in profiles" :key="profile.id" :value="profile.id">{{ profile.name }}</option>
        </select>
      </label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2 flex-1">
{{ t('Ficheiro do extrato') }} <input type="file" accept=".csv,.tsv,.txt,.xls,.xlsx,.ofx,.qfx,.qif,.mt940,.sta,.pdf" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-sm text-ink file:mr-3 file:rounded-md file:border-0 file:bg-surface-2 file:px-3 file:py-1 file:text-xs file:font-medium file:text-ink-2" :disabled="uploading" @change="onFileChange" />
      </label>
      <button type="button" class="min-h-10 rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink-2 disabled:opacity-50" :disabled="!selectedFile || previewing" @click="runPreview(false)">
        {{ previewing ? 'A analisar…' : t('Pré-visualizar') }}
      </button>
      <button type="button" class="min-h-10 rounded-lg bg-inkbtn px-4 py-2 text-sm font-medium text-inkbtn-ink hover:bg-inkbtn-hover disabled:opacity-50 disabled:cursor-not-allowed" :disabled="!canUpload" @click="submitUpload">
        {{ uploading ? t('A importar…') : t('Importar') }}
      </button>
    </div>

    <section v-if="preview" class="rounded-lg border border-line bg-surface-2 p-4 space-y-3" aria-labelledby="preview-title">
      <h3 id="preview-title" class="text-sm font-semibold text-ink">
{{ t('Deteção:') }} {{ preview.format }}<span v-if="preview.encoding"> · {{ preview.encoding }}</span>
{{ t('· confiança') }} {{ Math.round((preview.confidence || 0) * 100) }}% · {{ preview.totalMovements }} movimentos
      </h3>
      <p v-if="preview.warning" class="text-sm text-warning-ink" role="status">{{ preview.warning }}</p>
      <div v-if="preview.headers && preview.headers.length" class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label v-for="field in mappingFields" :key="field.key" class="flex flex-col gap-1 text-xs font-medium text-ink-2">
          {{ t(field.label) }}
          <select v-model.number="mapping[field.key]" class="min-h-10 rounded-lg border border-line-strong bg-surface px-2 py-1.5 text-sm text-ink">
            <option :value="undefined">{{ t('— nenhuma —') }}</option>
            <option v-for="(header, idx) in preview.headers" :key="idx" :value="idx">{{ header || `Coluna ${idx + 1}` }}</option>
          </select>
        </label>
        <label class="flex items-center gap-2 text-sm text-ink-2">
          <input v-model="mapping.invertSign" type="checkbox" class="h-4 w-4" /> {{ t('Inverter sinal dos valores') }} </label>
        <button type="button" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-sm font-medium text-ink-2" :disabled="previewing" @click="runPreview(true)">
{{ t('Reanalisar com este mapeamento') }} </button>
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">
{{ t('Guardar mapeamento como perfil (opcional)') }} <input v-model="saveProfileName" type="text" :placeholder="t('Ex.: Banco Exemplo CSV')" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-sm text-ink" />
        </label>
      </div>
      <div v-if="preview.preview && preview.preview.length" class="overflow-x-auto">
        <table class="w-full text-sm">
          <caption class="sr-only">{{ t('Primeiros movimentos detetados') }}</caption>
          <thead>
            <tr class="text-left text-xs text-muted">
              <th scope="col" class="py-1 pr-3">{{ t('Data') }}</th>
              <th scope="col" class="py-1 pr-3">{{ t('Descrição') }}</th>
              <th scope="col" class="py-1 text-right">{{ t('Valor') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(movement, idx) in preview.preview" :key="idx" class="border-t border-line">
              <td class="py-1 pr-3 text-ink-2">{{ movement.date }}</td>
              <td class="py-1 pr-3 text-ink">{{ movement.description }}</td>
              <td class="py-1 text-right tabular-nums text-ink">{{ formatSignedCents(movement.amount) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <div v-if="lastSummary" class="rounded-lg bg-positive-soft border border-positive-line p-3 text-sm text-positive-strong" role="status">
{{ t('Importação concluída:') }} {{ lastSummary.importedCount }} {{ t('importados,') }} {{ lastSummary.quarantinedCount }} {{ t('em quarentena,') }} {{ lastSummary.skippedAlreadyInQuarantine }} {{ t('já conhecidos,') }} {{ lastSummary.ignoredLinesInFile }} {{ t('linhas ignoradas (') }}{{ lastSummary.totalParsed }} {{ t('movimentos lidos).') }} <p v-if="lastSummary.balance_check" class="mt-1">
        <template v-if="lastSummary.balance_check.matches">{{ t('Saldo do extrato confere com o saldo da conta.') }}</template>
        <template v-else>
{{ t('Atenção: saldo do extrato difere do saldo da conta em') }} {{ (lastSummary.balance_check.difference / 100).toFixed(2) }} {{ t('€ (pode faltar histórico ou saldo inicial).') }} </template>
      </p>
    </div>
  </div>
</template>
