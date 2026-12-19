<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { computed, onMounted, ref, watch } from 'vue';
import { importService } from '../../services/importService.js';
import { formatSignedCents } from '../../utils/formatters.js';
import { UPLOAD_QUEUE_LIMITS, dedupeUploadFiles, processUploadQueue } from '../../utils/uploadQueue.js';

// Props & Emits
const props = defineProps({
  accounts: { type: Array, default: () => [] },
  uploading: { type: Boolean, default: false },
  lastSummary: { type: Object, default: null }
});
const emit = defineEmits(['upload']);

// Variables
const MAX_FILE_SIZE_BYTES = UPLOAD_QUEUE_LIMITS.maxFileBytes;
const selectedAccountId = ref('');
const selectedFiles = ref([]);
const batchPreview = ref(null);
const createDetected = ref(false);
const localError = ref('');
const preview = ref(null);
const previewing = ref(false);
const profiles = ref([]);
const selectedProfileId = ref('');
const saveProfileName = ref('');
const mapping = ref({});
const fileInput = ref(null);
const queueProgress = ref(null);
const failedResults = ref([]);
const importing = ref(false);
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
const busy = computed(() => props.uploading || importing.value || previewing.value);
const canUpload = computed(() => Boolean(selectedFiles.value.length && (selectedAccountId.value || createDetected.value)) && !busy.value);
const selectedBytes = computed(() => selectedFiles.value.reduce((total, file) => total + file.size, 0));
const progressPercent = computed(() => queueProgress.value?.total ? Math.round((queueProgress.value.completed / queueProgress.value.total) * 100) : 0);

// Helper Methods
function setFiles(fileList) {
  localError.value = '';
  preview.value = null;
  batchPreview.value = null;
  failedResults.value = [];
  const files = dedupeUploadFiles([...selectedFiles.value, ...(fileList || [])]);
  if (files.length > UPLOAD_QUEUE_LIMITS.maxSelectedFiles) {
    localError.value = t('Podes selecionar no máximo {0} ficheiros de cada vez.', [UPLOAD_QUEUE_LIMITS.maxSelectedFiles]);
    return;
  }
  if (files.some((file) => file.size > MAX_FILE_SIZE_BYTES)) {
    localError.value = t('O ficheiro excede o limite máximo de 5 MB.');
    return;
  }
  if (files.reduce((total, file) => total + file.size, 0) > UPLOAD_QUEUE_LIMITS.maxSelectedBytes) {
    localError.value = t('A seleção excede o limite total de 1 GB.');
    return;
  }
  selectedFiles.value = files;
}
function onFileChange(event) {
  setFiles(event.target.files);
  event.target.value = '';
}
function onDrop(event) { setFiles(event.dataTransfer?.files); }
function clearSelection() {
  selectedFiles.value = [];
  preview.value = null;
  batchPreview.value = null;
  failedResults.value = [];
  queueProgress.value = null;
  if (fileInput.value) fileInput.value.value = '';
}
function updateProgress(state) { queueProgress.value = state; }

async function runPreview(withMapping = false) {
  if (!selectedFiles.value.length) return;
  previewing.value = true;
  localError.value = '';
  try {
    const options = withMapping ? { mapping: mapping.value } : { profileId: selectedProfileId.value || null };
    if (selectedFiles.value.length === 1) {
      preview.value = await importService.previewStatement(selectedFiles.value[0], options);
      mapping.value = { ...(preview.value.mapping || {}) };
      batchPreview.value = null;
    } else {
      const queued = await processUploadQueue(
        selectedFiles.value,
        (chunk) => importService.previewBatch(chunk, options),
        { onProgress: updateProgress }
      );
      batchPreview.value = queued.summary;
      failedResults.value = queued.failures;
      preview.value = null;
    }
  } catch (error) {
    localError.value = error.message;
  } finally {
    previewing.value = false;
  }
}

async function submitUpload() {
  if (!canUpload.value) return;
  importing.value = true;
  localError.value = '';
  failedResults.value = [];
  const files = [...selectedFiles.value];
  const options = {
    mapping: preview.value ? mapping.value : null,
    profileId: selectedProfileId.value || null,
    saveProfileName: saveProfileName.value.trim() || null,
    createDetectedAccount: createDetected.value
  };
  try {
    let queued;
    if (files.length === 1 && !createDetected.value) {
      updateProgress({ phase: 'processing', total: 1, completed: 0, succeeded: 0, failed: 0, chunk: 1, chunks: 1, currentFiles: [files[0].name] });
      try {
        const summary = await importService.uploadStatement(Number(selectedAccountId.value), files[0], options);
        queued = {
          completedFiles: files,
          failedFiles: [],
          failures: [],
          summary: { ...summary, total_files: 1, ok_files: 1, failed_files: 0 }
        };
      } catch (error) {
        queued = {
          completedFiles: [],
          failedFiles: files,
          failures: [{ filename: files[0].name, ok: false, error: error.message }],
          summary: { total_files: 1, ok_files: 0, failed_files: 1, importedCount: 0, quarantinedCount: 0, skippedAlreadyInQuarantine: 0, ignoredLinesInFile: 0, totalParsed: 0 }
        };
      }
      updateProgress({ phase: 'complete', total: 1, completed: 1, succeeded: queued.completedFiles.length, failed: queued.failedFiles.length, chunk: 1, chunks: 1, currentFiles: [] });
    } else {
      queued = await processUploadQueue(
        files,
        (chunk, { accountId }) => importService.uploadBatch(
          accountId || (createDetected.value ? null : Number(selectedAccountId.value)),
          chunk,
          options
        ),
        { onProgress: updateProgress }
      );
    }
    selectedFiles.value = queued.failedFiles;
    failedResults.value = queued.failures;
    preview.value = null;
    batchPreview.value = null;
    if (fileInput.value) fileInput.value.value = '';
    emit('upload', queued.summary);
  } catch (error) {
    localError.value = error.message;
  } finally {
    importing.value = false;
  }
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
{{ t('CSV/TSV, XLS/XLSX, OFX/QFX, QIF, MT940 ou PDF Santander. Podes selecionar até 500 ficheiros de 5 MB; são processados em fila, apenas neste computador. Movimentos suspeitos de duplicação vão para a quarentena.') }} </p>
    </div>

    <div v-if="localError" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-sm text-negative" role="alert">
      {{ localError }}
    </div>

    <div class="flex flex-col sm:flex-row gap-3 sm:items-end">
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">
{{ t('Conta') }} <select v-model="selectedAccountId" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" :disabled="busy || importableAccounts.length === 0">
          <option v-for="acc in importableAccounts" :key="acc.id" :value="acc.id">{{ acc.name }} ({{ acc.currency || 'EUR' }})</option>
        </select>
      </label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">
{{ t('Perfil de importação') }} <select v-model="selectedProfileId" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" :disabled="busy">
          <option value="">{{ t('Deteção automática') }}</option>
          <option v-for="profile in profiles" :key="profile.id" :value="profile.id">{{ profile.name }}</option>
        </select>
      </label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2 flex-1" @dragover.prevent @drop.prevent="onDrop">
{{ t('Ficheiros do extrato (vários de uma vez)') }} <input ref="fileInput" type="file" multiple accept=".csv,.tsv,.txt,.xls,.xlsx,.ofx,.qfx,.qif,.mt940,.sta,.pdf" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-sm text-ink file:mr-3 file:rounded-md file:border-0 file:bg-surface-2 file:px-3 file:py-1 file:text-xs file:font-medium file:text-ink-2" :disabled="busy" @change="onFileChange" />
        <span v-if="selectedFiles.length" class="text-xs text-muted">{{ selectedFiles.length }} {{ t('ficheiro(s) selecionado(s)') }} · {{ (selectedBytes / 1024 / 1024).toFixed(1) }} MB</span>
      </label>
      <label class="flex items-center gap-2 text-sm text-ink-2">
        <input v-model="createDetected" type="checkbox" class="h-4 w-4" />
        {{ t('Criar/usar conta detetada no ficheiro') }}
      </label>
      <button type="button" class="min-h-10 rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink-2" :disabled="!selectedFiles.length || busy" @click="runPreview(false)">
        {{ previewing ? t('A analisar…') : t('Pré-visualizar') }}
      </button>
      <button type="button" class="min-h-10 rounded-lg bg-inkbtn px-4 py-2 text-sm font-medium text-inkbtn-ink hover:bg-inkbtn-hover disabled:cursor-not-allowed" :disabled="!canUpload" @click="submitUpload">
        {{ importing ? t('A importar…') : (failedResults.length ? t('Tentar novamente os falhados') : t('Importar')) }}
      </button>
    </div>

    <div v-if="selectedFiles.length" class="flex flex-wrap items-center gap-2">
      <button type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-sm font-medium text-ink-2" :disabled="busy" @click="clearSelection">{{ t('Limpar seleção') }}</button>
      <span class="text-xs text-muted">{{ t('Os concluídos saem da seleção; os falhados ficam para nova tentativa.') }}</span>
    </div>

    <section v-if="queueProgress && queueProgress.phase !== 'ready'" class="rounded-lg border border-line bg-surface-2 p-4 space-y-2" aria-live="polite">
      <div class="flex flex-wrap justify-between gap-2 text-sm text-ink-2">
        <span>{{ queueProgress.phase === 'complete' ? t('Fila concluída') : t('A processar ficheiros em fila…') }}</span>
        <strong>{{ queueProgress.completed }}/{{ queueProgress.total }} · {{ progressPercent }}%</strong>
      </div>
      <progress class="h-3 w-full" :value="queueProgress.completed" :max="queueProgress.total" :aria-label="t('Progresso da fila de ficheiros')"></progress>
      <p class="text-xs text-muted">
        {{ t('Lote') }} {{ queueProgress.chunk }}/{{ queueProgress.chunks }} · {{ queueProgress.succeeded }} {{ t('concluídos') }} · {{ queueProgress.failed }} {{ t('falhados') }}
        <span v-if="queueProgress.currentFiles?.length"> · {{ queueProgress.currentFiles[0] }}<span v-if="queueProgress.currentFiles.length > 1"> +{{ queueProgress.currentFiles.length - 1 }}</span></span>
      </p>
    </section>

    <section v-if="failedResults.length" class="rounded-lg border border-negative-line bg-negative-soft p-4 space-y-2" role="alert">
      <h3 class="text-sm font-semibold text-negative">{{ failedResults.length }} {{ t('ficheiro(s) falharam e ficaram selecionados') }}</h3>
      <ul class="max-h-48 overflow-auto text-sm text-negative space-y-1">
        <li v-for="failure in failedResults" :key="failure.filename">{{ failure.filename }} — {{ failure.error }}</li>
      </ul>
    </section>

    <section v-if="batchPreview" class="rounded-lg border border-line bg-surface-2 p-4 space-y-2" aria-label="batch-preview">
      <h3 class="text-sm font-semibold text-ink">{{ t('Pré-visualização do lote') }}: {{ batchPreview.ok_files }}/{{ batchPreview.total_files }} · {{ batchPreview.totalMovements }} {{ t('movimentos') }}</h3>
      <details><summary class="cursor-pointer text-sm font-medium text-ink-2">{{ t('Ver detalhe por ficheiro') }}</summary><ul class="mt-2 max-h-72 overflow-auto text-sm space-y-1">
        <li v-for="item in batchPreview.files" :key="item.filename" :class="item.ok ? 'text-ink-2' : 'text-negative'">
          {{ item.filename }} —
          <template v-if="item.ok">{{ item.preview.totalMovements }} {{ t('movimentos') }}<span v-if="item.preview.detectedAccount"> · {{ item.preview.detectedAccount.suggested_name }}</span><span v-if="item.preview.statementPeriod"> · {{ item.preview.statementPeriod.start }} → {{ item.preview.statementPeriod.end }}</span><span v-if="item.preview.balanceValidation"> · {{ item.preview.balanceValidation.ok ? t('saldo confere') : t('saldo não confere') }}</span></template>
          <template v-else>{{ item.error }}</template>
        </li>
      </ul></details>
    </section>

    <section v-if="preview" class="rounded-lg border border-line bg-surface-2 p-4 space-y-3" aria-labelledby="preview-title">
      <h3 id="preview-title" class="text-sm font-semibold text-ink">
{{ t('Deteção:') }} {{ preview.format }}<span v-if="preview.encoding"> · {{ preview.encoding }}</span>
{{ t('· confiança') }} {{ Math.round((preview.confidence || 0) * 100) }}% · {{ preview.totalMovements }} movimentos
      </h3>
      <p v-if="preview.statementPeriod" class="text-sm font-medium text-ink" role="status">{{ t('Período do extrato:') }} {{ preview.statementPeriod.start }} → {{ preview.statementPeriod.end }}</p>
      <p v-if="preview.warning" class="text-sm text-warning-ink" role="status">{{ preview.warning }}</p>
      <p v-if="preview.detectedAccount" class="text-sm text-ink-2">{{ t('Conta detetada:') }} {{ preview.detectedAccount.suggested_name }} ({{ preview.detectedAccount.currency }})</p>
      <p v-if="preview.balanceValidation" class="text-sm" :class="preview.balanceValidation.ok ? 'text-positive-strong' : 'text-negative'" role="status">
        {{ preview.balanceValidation.ok ? t('Saldo inicial + movimentos confere com o saldo final.') : t('Saldo inicial + movimentos NÃO confere com o saldo final.') }}
      </p>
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
