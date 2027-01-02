// Lógica de upload/pré-visualização de extratos (ADR 006): extraída de
// StatementUploadCard.vue, que fica só com o template. Comportamento igual:
// sem conta por defeito (Dinheiro nunca é destino silencioso), fila com
// progresso, falhados retidos para nova tentativa.
import { computed, onMounted, ref } from 'vue';
import { useI18n } from '../i18n/index.js';
import { importService } from '../services/importService.js';
import { backendText } from '../utils/backendText.js';
import { useActionBusy } from './useActionBusy.js';
import { useListControls } from './useListControls.js';
import { isPreviewStale } from '../utils/importPreview.js';
import { useSortable } from './useSortable.js';
import { confirmDanger } from '../services/confirmDialog.js';
import {
  UPLOAD_QUEUE_LIMITS,
  dedupeUploadFiles,
  failedFilesCsv,
  normalizeUploadFileResults,
  processUploadQueue,
  uploadSummaryTone
} from '../utils/uploadQueue.js';

export function useStatementUpload(props, emit) {
  const { t } = useI18n();
  const MAX_FILE_SIZE_BYTES = UPLOAD_QUEUE_LIMITS.maxFileBytes;
  const selectedAccountId = ref('');
  const selectedFiles = ref([]);
  const batchPreview = ref(null);
  const createDetected = ref(true);
  const localError = ref('');
  const preview = ref(null);
  const { sortKey: previewSortKey, sortDir: previewSortDir, toggleSort: togglePreviewSort, sortedRows: sortedPreview } = useSortable({
    key: 'statement-preview',
    rows: () => preview.value?.preview ?? [],
    columns: { date: { defaultDir: 'desc' }, description: {}, amount: { defaultDir: 'desc' } },
    defaultSort: { key: 'date', dir: 'asc' }
  });
  const previewing = ref(false);
  const profiles = ref([]);
  const selectedProfileId = ref('');
  const saveProfileName = ref('');
  const mapping = ref({});
  const fileInput = ref(null);
  const queueProgress = ref(null);
  const fileResults = ref([]);
  const lastOperation = ref('');
  const previewValidFiles = ref(null);
  const previewSnapshot = ref(null);
  const previewFailedFiles = ref([]);
  const retryFiles = ref(null);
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
  const filesToImport = computed(() => previewValidFiles.value ?? retryFiles.value ?? selectedFiles.value);
  const previewStale = computed(() => isPreviewStale(previewSnapshot.value, {
    accountId: selectedAccountId.value,
    profileId: selectedProfileId.value,
    createDetected: createDetected.value,
    mapping: mapping.value
  }));
  const detectedNames = computed(() => {
    const names = [];
    if (preview.value?.account_check?.detected?.suggested_name) names.push(preview.value.account_check.detected.suggested_name);
    names.push(...(batchSummary.value?.detected || []));
    return [...new Set(names)];
  });
  const selectedAccount = computed(() => importableAccounts.value.find((a) => String(a.id) === String(selectedAccountId.value)) || null);
  const cashMismatch = computed(() => Boolean(!createDetected.value && detectedNames.value.length
    && selectedAccount.value?.type === 'CASH'));
  const canUpload = computed(() => Boolean(filesToImport.value.length && (selectedAccountId.value || createDetected.value)) && !busy.value && !previewStale.value && !cashMismatch.value);
  const selectedBytes = computed(() => selectedFiles.value.reduce((total, file) => total + file.size, 0));
  const progressPercent = computed(() => queueProgress.value?.total ? Math.round((queueProgress.value.completed / queueProgress.value.total) * 100) : 0);
  const failedResults = computed(() => fileResults.value.filter((result) => !result.ok));
  const summaryTone = computed(() => uploadSummaryTone(props.lastSummary));
  const batchSummary = computed(() => {
    const previews = fileResults.value.filter((r) => r.ok && r.phase === 'preview').map((r) => r.preview).filter(Boolean);
    if (!previews.length) return null;
    const sum = (fn) => previews.reduce((total, pv) => total + (fn(pv) || 0), 0);
    const starts = previews.map((pv) => pv.summary?.date_start).filter(Boolean).sort();
    const ends = previews.map((pv) => pv.summary?.date_end).filter(Boolean).sort();
    return {
      files: previews.length,
      movements: sum((pv) => pv.summary?.movements),
      totalIn: sum((pv) => pv.summary?.total_in),
      totalOut: sum((pv) => pv.summary?.total_out),
      net: sum((pv) => pv.summary?.net),
      duplicates: sum((pv) => pv.summary?.duplicates_estimate?.quarantine_estimate),
      dateStart: starts[0] || null,
      dateEnd: ends.at(-1) || null,
      detected: [...new Set(previews.map((pv) => pv.account_check?.detected?.suggested_name).filter(Boolean))],
      warnings: [...new Set(previews.flatMap((pv) => pv.summary?.warnings || []))]
    };
  });
  function warningLabel(code) {
    return {
      NEW_ACCOUNT: t('Conta nova será criada se confirmares a conta detetada.'),
      SIMILAR_ACCOUNT: t('Já existe uma conta semelhante — confirma se não é a mesma conta outra vez.'),
      DUPLICATES_LIKELY: t('Duplicados prováveis: já existem movimentos iguais/semelhantes. Vão para a quarentena, não entram duas vezes; decides em Organizar.'),
      PERIOD_OVERLAP: t('Sobreposição: este período já tem movimentos nesta conta. Os repetidos vão para a quarentena e não contam duas vezes; revê-os em Organizar.'),
      BALANCE_MISMATCH: t('O saldo do extrato não confere.'),
      NO_ACCOUNT_DETECTED: t('Não foi detetada conta no ficheiro: escolhe a conta de destino.')
    }[code] || backendText(code);
  }
  const importButtonLabel = computed(() => {
    if (importing.value) return t('A importar…');
    if (lastOperation.value === 'import' && failedResults.value.length) return t('Tentar novamente os falhados');
    if (lastOperation.value === 'preview' && failedResults.value.length) {
      return `${t('Importar válidos')} (${filesToImport.value.length})`;
    }
    return t('Importar');
  });

  // Helper Methods
  function resetPreviewState() {
    previewSnapshot.value = null;
    preview.value = null;
    batchPreview.value = null;
    previewValidFiles.value = null;
    previewFailedFiles.value = [];
    retryFiles.value = null;
  }
  function setFiles(fileList) {
    // Validar ANTES de mexer no estado: seleção inválida não destrói a
    // pré-visualização nem a seleção anterior.
    const incoming = [...(fileList || [])];
    const oversize = incoming.filter((file) => file.size > MAX_FILE_SIZE_BYTES);
    const validIncoming = incoming.filter((file) => file.size <= MAX_FILE_SIZE_BYTES);
    const files = dedupeUploadFiles([...selectedFiles.value, ...validIncoming]);
    if (files.length > UPLOAD_QUEUE_LIMITS.maxSelectedFiles) {
      localError.value = t('Podes selecionar no máximo {0} ficheiros de cada vez. Nada foi alterado.', [UPLOAD_QUEUE_LIMITS.maxSelectedFiles]);
      return;
    }
    if (files.reduce((total, file) => total + file.size, 0) > UPLOAD_QUEUE_LIMITS.maxSelectedBytes) {
      localError.value = t('A seleção excede o limite total de 1 GB. Nada foi alterado.');
      return;
    }
    localError.value = oversize.length
      ? t('Ignorado(s) por exceder 5 MB: {0}.', [oversize.map((file) => file.name).join(', ')])
      : '';
    resetPreviewState();
    lastOperation.value = '';
    emit('clear-summary');
    selectedFiles.value = files;
  }
  function removeFile(file) {
    selectedFiles.value = selectedFiles.value.filter((item) => item !== file);
    resetPreviewState();
    lastOperation.value = '';
  }
  function onFileChange(event) {
    setFiles(event.target.files);
    event.target.value = '';
  }
  function onDrop(event) { setFiles(event.dataTransfer?.files); }
  function clearSelection() {
    selectedFiles.value = [];
    resetPreviewState();
    fileResults.value = [];
    lastOperation.value = '';
    queueProgress.value = null;
    emit('clear-summary');
    if (fileInput.value) fileInput.value.value = '';
  }
  function exportFailedFiles() {
    const blob = new Blob([failedFilesCsv(fileResults.value)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ficheiros-falhados.csv';
    link.click();
    URL.revokeObjectURL(url);
  }
  function updateProgress(state) { queueProgress.value = state; }

  async function runPreview(withMapping = false) {
    if (!selectedFiles.value.length || busy.value) return;
    // Inputs desta análise: se mudarem depois, a pré-visualização fica stale.
    const usedInputs = {
      accountId: selectedAccountId.value,
      profileId: selectedProfileId.value,
      createDetected: createDetected.value,
      mapping: { ...mapping.value }
    };
    previewing.value = true;
    localError.value = '';
    emit('clear-summary');
    retryFiles.value = null;
    try {
      const options = { ...(withMapping ? { mapping: mapping.value } : { profileId: selectedProfileId.value || null }), accountId: selectedAccountId.value || null };
      if (selectedFiles.value.length === 1) {
        try {
          preview.value = await importService.previewStatement(selectedFiles.value[0], options);
          mapping.value = { ...(preview.value.mapping || {}) };
          previewSnapshot.value = { ...usedInputs, mapping: withMapping ? usedInputs.mapping : { ...mapping.value } };
          batchPreview.value = null;
          previewValidFiles.value = [...selectedFiles.value];
          previewFailedFiles.value = [];
          fileResults.value = normalizeUploadFileResults([
            { filename: selectedFiles.value[0].name, ok: true, preview: preview.value }
          ], 'preview');
        } catch (error) {
          previewSnapshot.value = null;
          preview.value = null;
          previewValidFiles.value = [];
          previewFailedFiles.value = [...selectedFiles.value];
          fileResults.value = normalizeUploadFileResults([
            { filename: selectedFiles.value[0].name, ok: false, error: error.message }
          ], 'preview');
        }
      } else {
        const queued = await processUploadQueue(
          selectedFiles.value,
          (chunk) => importService.previewBatch(chunk, options),
          { onProgress: updateProgress }
        );
        previewSnapshot.value = usedInputs;
        batchPreview.value = queued.summary;
        previewValidFiles.value = queued.completedFiles;
        previewFailedFiles.value = queued.failedFiles;
        fileResults.value = normalizeUploadFileResults(queued.results, 'preview');
        preview.value = null;
      }
      lastOperation.value = 'preview';
    } catch (error) {
      localError.value = error.message;
    } finally {
      previewing.value = false;
    }
  }

  async function submitUpload() {
    if (!canUpload.value || previewStale.value) return;
    importing.value = true;
    localError.value = '';
    emit('clear-summary');
    const files = [...filesToImport.value];
    const retainedPreviewFailures = selectedFiles.value.filter((file) => !files.includes(file));
    const retainedPreviewResults = fileResults.value.filter((result) => !result.ok && result.phase === 'preview' && retainedPreviewFailures.some((file) => file.name === result.filename));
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
            results: [{ filename: files[0].name, ok: true, summary }],
            summary: { ...summary, total_files: 1, ok_files: 1, failed_files: 0 }
          };
        } catch (error) {
          queued = {
            completedFiles: [],
            failedFiles: files,
            failures: [{ filename: files[0].name, ok: false, error: error.message }],
            results: [{ filename: files[0].name, ok: false, error: error.message }],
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
      selectedFiles.value = dedupeUploadFiles([...queued.failedFiles, ...retainedPreviewFailures]);
      fileResults.value = [
        ...normalizeUploadFileResults(queued.results, 'import'),
        ...retainedPreviewResults
      ];
      lastOperation.value = 'import';
      retryFiles.value = queued.failedFiles;
      queued.summary = {
        ...queued.summary,
        total_files: (queued.summary.total_files || files.length) + retainedPreviewFailures.length,
        failed_files: (queued.summary.failed_files || 0) + retainedPreviewFailures.length
      };
      const nextRetryFiles = retryFiles.value;
      resetPreviewState();
      retryFiles.value = nextRetryFiles;
      if (fileInput.value) fileInput.value.value = '';
      emit('upload', queued.summary);
    } catch (error) {
      localError.value = error.message;
    } finally {
      importing.value = false;
    }
  }

  // Lifecycle
  // Sem conta por defeito: Dinheiro nunca é destino silencioso de um extrato.
  // Ou se confirma a conta detetada, ou se escolhe uma conta explicitamente.

  const { isBusy: isProfileBusy, run: runProfileBusy } = useActionBusy();
  const profileSortOptions = [
    { value: 'name', label: 'Nome', get: (profile) => profile.name }
  ];
  const { query: profileQuery, sortValue: profileSort, sortDir: profileSortDir, page: profilePage, visibleRows: visibleProfiles, totalFiltered: profileTotal, totalPages: profilePages, toggleSortDir: toggleProfileSortDir } =
    useListControls(profiles, { searchText: (profile) => profile.name, sortOptions: profileSortOptions, pageSize: 10 });
  async function loadProfiles() {
    try {
      profiles.value = await importService.getProfiles();
    } catch (error) {
      localError.value = t('Não foi possível carregar os perfis de importação: {0}', [error.message]);
    }
  }
  async function removeProfile(profile) {
    if (!await confirmDanger(t('Eliminar o perfil de importação "{0}"?', [profile.name]))) return;
    localError.value = '';
    await runProfileBusy(`profile-delete:${profile.id}`, async () => {
      try {
        await importService.deleteProfile(profile.id);
        if (String(selectedProfileId.value) === String(profile.id)) selectedProfileId.value = '';
        await loadProfiles();
      } catch (error) {
        localError.value = error.message;
      }
    });
  }
  onMounted(loadProfiles);
  return {
    selectedAccountId, selectedFiles, batchPreview, createDetected, localError, preview,
    previewSortKey, previewSortDir, togglePreviewSort, sortedPreview, previewing, profiles,
    selectedProfileId, saveProfileName, mapping, fileInput, queueProgress, fileResults,
    mappingFields, importableAccounts, busy, filesToImport, previewStale, detectedNames,
    cashMismatch, canUpload, selectedBytes, progressPercent, failedResults, summaryTone,
    batchSummary, warningLabel, importButtonLabel, removeFile, onFileChange, onDrop,
    clearSelection, exportFailedFiles, runPreview, submitUpload, isProfileBusy,
    profileSortOptions, profileQuery, profileSort, profileSortDir, profilePage,
    visibleProfiles, profileTotal, profilePages, toggleProfileSortDir, removeProfile
  };
}
