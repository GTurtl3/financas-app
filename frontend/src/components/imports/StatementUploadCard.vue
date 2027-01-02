<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { formatCents, formatLocaleNumber, formatSignedCents, maskSensitiveText } from '../../utils/formatters.js';
import { backendText } from '../../utils/backendText.js';
import ListControls from '../layout/ListControls.vue';
import SortableTh from '../SortableTh.vue';
import { useStatementUpload } from '../../composables/useStatementUpload.js';

// Props & Emits
const props = defineProps({
  accounts: { type: Array, default: () => [] },
  uploading: { type: Boolean, default: false },
  lastSummary: { type: Object, default: null }
});
const emit = defineEmits(['upload', 'clear-summary']);

const {
  selectedAccountId, selectedFiles, batchPreview, createDetected, localError, preview,
    previewSortKey, previewSortDir, togglePreviewSort, sortedPreview, previewing, profiles,
    selectedProfileId, saveProfileName, mapping, fileInput, queueProgress, fileResults,
    mappingFields, importableAccounts, busy, filesToImport, previewStale, detectedNames,
    cashMismatch, canUpload, selectedBytes, progressPercent, failedResults, summaryTone,
    batchSummary, warningLabel, importButtonLabel, removeFile, onFileChange, onDrop,
    clearSelection, exportFailedFiles, runPreview, submitUpload, isProfileBusy,
    profileSortOptions, profileQuery, profileSort, profileSortDir, profilePage,
    visibleProfiles, profileTotal, profilePages, toggleProfileSortDir, removeProfile
} = useStatementUpload(props, emit);
</script>

<template>
  <div class="bg-surface rounded-xl border border-line shadow-xs p-5 space-y-4">
    <div>
      <h2 class="text-base font-semibold text-ink">{{ t('Carregar extrato (qualquer banco)') }}</h2>
      <p class="text-xs text-muted mt-1">
{{ t('CSV/TSV, XLS/XLSX, OFX/QFX, QIF, MT940 ou PDF Santander. Podes selecionar até 500 ficheiros de 5 MB; são processados em fila, apenas neste computador. Movimentos suspeitos de duplicação vão para a quarentena.') }} </p>
    </div>

    <div v-if="localError" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-sm text-negative" role="alert">
      {{ localError }}
    </div>

    <div v-if="detectedNames.length && createDetected" class="rounded-lg bg-positive-soft border border-positive-line p-3 text-sm text-positive-strong" role="status">
      {{ t('Os movimentos vão para a conta detetada: {0}. Não vão para Dinheiro.', [detectedNames.join(', ')]) }}
    </div>
    <div v-if="cashMismatch" class="rounded-lg bg-warning-soft border border-warning-line p-3 text-sm text-warning-ink" role="alert">
      {{ t('Este extrato é de {0}, não de Dinheiro. Marca a opção da conta detetada ou escolhe outra conta.', [detectedNames.join(', ')]) }}
    </div>
    <div v-if="previewStale" class="rounded-lg bg-warning-soft border border-warning-line p-3 text-sm text-warning-ink" role="alert">
      {{ t('Mudaste a conta, o perfil ou o mapeamento depois da pré-visualização. Reanalisa antes de importar para confirmares os movimentos certos.') }}
    </div>

    <div class="flex flex-col flex-wrap gap-3 sm:flex-row sm:items-end">
      <label class="flex min-w-0 flex-1 basis-48 flex-col gap-1 text-xs font-medium text-ink-2">
{{ t('Conta') }} <select v-model="selectedAccountId" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" :disabled="busy || importableAccounts.length === 0">
          <option value="">{{ t('Escolhe a conta…') }}</option>
          <option v-for="acc in importableAccounts" :key="acc.id" :value="acc.id">{{ acc.name }} ({{ acc.currency || 'EUR' }})</option>
        </select>
      </label>
      <label class="flex min-w-0 flex-1 basis-48 flex-col gap-1 text-xs font-medium text-ink-2">
{{ t('Perfil de importação') }} <select v-model="selectedProfileId" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" :disabled="busy">
          <option value="">{{ t('Deteção automática') }}</option>
          <option v-for="profile in profiles" :key="profile.id" :value="profile.id">{{ profile.name }}</option>
        </select>
      </label>
      <label class="flex min-w-0 flex-1 basis-64 flex-col gap-1 text-xs font-medium text-ink-2" @dragover.prevent @drop.prevent="onDrop">
{{ t('Ficheiros do extrato (vários de uma vez)') }} <input ref="fileInput" type="file" multiple accept=".csv,.tsv,.txt,.xls,.xlsx,.ofx,.qfx,.qif,.mt940,.sta,.pdf" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-sm text-ink file:mr-3 file:rounded-md file:border-0 file:bg-surface-2 file:px-3 file:py-1 file:text-xs file:font-medium file:text-ink-2" :disabled="busy" @change="onFileChange" />
        <span v-if="selectedFiles.length" class="text-xs text-muted">{{ selectedFiles.length }} {{ t('ficheiro(s) selecionado(s)') }} · {{ formatLocaleNumber(selectedBytes / 1024 / 1024, 1) }} MB</span>
      </label>
      <label class="flex items-center gap-2 text-sm text-ink-2">
        <input v-model="createDetected" type="checkbox" class="h-4 w-4" :disabled="busy" />
        {{ t('Criar/usar a conta detetada no ficheiro (recomendado)') }}
      </label>
      <button type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink-2" :disabled="!selectedFiles.length || busy" @click="runPreview(false)">
        {{ previewing ? t('A analisar…') : t('Pré-visualizar') }}
      </button>
      <button type="button" class="min-h-11 rounded-lg bg-inkbtn px-4 py-2 text-sm font-medium text-inkbtn-ink hover:bg-inkbtn-hover disabled:cursor-not-allowed" :disabled="!canUpload" @click="submitUpload">
        {{ importButtonLabel }}
      </button>
    </div>

    <ul v-if="selectedFiles.length" class="space-y-1" :aria-label="t('Ficheiros selecionados')">
      <li v-for="file in selectedFiles" :key="`${file.name}-${file.size}-${file.lastModified}`" class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2 px-3 py-1 text-sm text-ink-2">
        <span class="break-all">{{ file.name }} <span class="text-muted">({{ formatLocaleNumber(file.size / 1024, 0) }} KB)</span></span>
        <button type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium text-ink-2" :disabled="busy" :aria-label="t('Remover ficheiro {0}', [file.name])" @click="removeFile(file)">{{ t('Remover') }}</button>
      </li>
    </ul>
    <details v-if="profiles.length" class="rounded-lg border border-line bg-surface-2 p-3">
      <summary class="cursor-pointer text-sm font-semibold text-ink">{{ t('Perfis de importação guardados ({0})', [profiles.length]) }}</summary>
      <div class="mt-3 space-y-2">
        <ListControls
          v-model:query="profileQuery" v-model:sort-value="profileSort" v-model:page="profilePage"
          :sort-dir="profileSortDir" :sort-options="profileSortOptions" :total="profileTotal" :total-pages="profilePages"
          :search-label="t('Pesquisar perfis de importação')" @toggle-sort-dir="toggleProfileSortDir"
        />
        <ul class="divide-y divide-line">
          <li v-for="profile in visibleProfiles" :key="profile.id" class="flex flex-wrap items-center justify-between gap-2 py-2 text-sm text-ink-2">
            <span>{{ profile.name }}</span>
            <span class="flex gap-2">
              <button type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium" :aria-pressed="String(selectedProfileId) === String(profile.id)" @click="selectedProfileId = profile.id">{{ t('Usar perfil') }}</button>
              <button type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium text-negative" :disabled="isProfileBusy(`profile-delete:${profile.id}`)" :aria-label="t('Eliminar perfil {0}', [profile.name])" @click="removeProfile(profile)">{{ t('Eliminar') }}</button>
            </span>
          </li>
        </ul>
      </div>
    </details>
    <div v-if="selectedFiles.length || fileResults.length" class="flex flex-wrap items-center gap-2">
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

    <section v-if="fileResults.length" class="rounded-lg border border-line bg-surface-2 p-4 space-y-3" aria-labelledby="file-results-title">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 id="file-results-title" class="text-sm font-semibold text-ink">
          {{ t('Resultado por ficheiro') }}: {{ fileResults.filter((result) => result.ok).length }} {{ t('concluídos') }} · {{ failedResults.length }} {{ t('falhados') }}
        </h3>
        <button v-if="failedResults.length" type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-sm font-medium text-ink-2" @click="exportFailedFiles">
          {{ t('Exportar falhados (CSV)') }}
        </button>
      </div>
      <p v-if="failedResults.length" class="text-sm text-negative" role="alert">
        {{ failedResults.length }} {{ t('ficheiro(s) falharam e ficaram selecionados') }}
      </p>
      <ul class="max-h-72 overflow-auto text-sm space-y-2">
        <li v-for="(result, index) in fileResults" :key="`${result.phase}-${result.filename}-${index}`" class="rounded-lg border border-line bg-surface p-3">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <strong class="break-all text-ink">{{ result.filename }}</strong>
            <span :class="result.ok ? 'text-positive-strong' : 'text-negative'">
              {{ result.ok ? t('Concluído') : t('Falhou') }} · {{ result.phase === 'preview' ? t('Pré-visualização') : t('Importação') }}
            </span>
          </div>
          <p v-if="!result.ok" class="mt-1 text-negative">{{ result.error }}</p>
          <p v-else-if="result.phase === 'preview'" class="mt-1 text-ink-2">{{ result.movements }} {{ t('movimentos') }}</p>
          <p v-else class="mt-1 text-ink-2">
            {{ result.importedCount }} {{ t('importados,') }} {{ result.quarantinedCount }} {{ t('em quarentena,') }}
            {{ result.skippedAlreadyInQuarantine }} {{ t('já conhecidos,') }} {{ result.ignoredLinesInFile }}
            {{ t('linhas ignoradas (') }}{{ result.totalParsed }} {{ t('movimentos lidos).') }}
          </p>
        </li>
      </ul>
    </section>

    <section v-if="batchSummary && !preview" class="rounded-lg border border-line-strong bg-surface p-4 space-y-2" aria-labelledby="batch-confirm-title">
      <h3 id="batch-confirm-title" class="text-sm font-bold text-ink">{{ t('Confirma antes de importar') }}</h3>
      <p class="text-sm text-ink-2">
        {{ batchSummary.files }} {{ t('ficheiros') }} · {{ batchSummary.movements }} {{ t('movimentos') }}
        <span v-if="batchSummary.dateStart"> · {{ batchSummary.dateStart }} → {{ batchSummary.dateEnd }}</span>
      </p>
      <p class="text-sm text-ink-2">
        {{ t('Entradas') }} {{ formatSignedCents(batchSummary.totalIn) }} ·
        {{ t('Saídas') }} {{ formatSignedCents(batchSummary.totalOut) }} ·
        {{ t('Líquido') }} {{ formatSignedCents(batchSummary.net) }}
      </p>
      <p v-if="batchSummary.detected.length" class="text-sm text-ink-2">{{ t('Conta detetada:') }} {{ batchSummary.detected.join(', ') }}</p>
      <p v-if="batchSummary.duplicates" class="text-sm text-warning-ink" role="status">
        {{ t('{0} movimentos provavelmente duplicados (quarentena estimada).', [batchSummary.duplicates]) }}
      </p>
      <ul v-if="batchSummary.warnings.length" class="space-y-1 text-sm text-warning-ink">
        <li v-for="code in batchSummary.warnings" :key="code" role="status">⚠ {{ warningLabel(code) }}</li>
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
{{ t('· confiança') }} {{ Math.round((preview.confidence || 0) * 100) }}% · {{ t('{0} movimentos', [preview.totalMovements]) }}
      </h3>
      <div v-if="preview.summary" class="rounded-lg border border-line-strong bg-surface p-3 space-y-1">
        <p class="text-sm font-bold text-ink">{{ t('Confirma antes de importar') }}</p>
        <p class="text-sm text-ink-2">
          <template v-if="preview.account_check?.target_account">{{ t('Conta de destino:') }} <strong>{{ preview.account_check.target_account.name }}</strong> · </template>
          <template v-if="preview.account_check?.detected">{{ t('Conta detetada:') }} <strong>{{ preview.account_check.detected.suggested_name }}</strong>{{ preview.account_check.detected.is_new ? ` (${t('nova')})` : '' }} · </template>
          {{ preview.summary.movements }} {{ t('movimentos') }}
          <span v-if="preview.summary.date_start"> · {{ preview.summary.date_start }} → {{ preview.summary.date_end }}</span>
        </p>
        <p class="text-sm text-ink-2">
          {{ t('Entradas') }} {{ formatSignedCents(preview.summary.total_in) }} ·
          {{ t('Saídas') }} {{ formatSignedCents(preview.summary.total_out) }} ·
          {{ t('Líquido') }} {{ formatSignedCents(preview.summary.net) }}
        </p>
        <p v-if="preview.summary.opening_balance !== null || preview.summary.closing_balance !== null" class="text-sm text-ink-2">
          {{ t('Saldo inicial') }} {{ preview.summary.opening_balance === null ? '—' : formatSignedCents(preview.summary.opening_balance) }}
          → {{ t('Saldo final') }} {{ preview.summary.closing_balance === null ? '—' : formatSignedCents(preview.summary.closing_balance) }}
        </p>
        <p v-if="preview.summary.duplicates_estimate" class="text-sm text-ink-2">
          {{ t('Duplicados estimados:') }} {{ preview.summary.duplicates_estimate.quarantine_estimate }}
          ({{ preview.summary.duplicates_estimate.exact }} {{ t('exatos') }}, {{ preview.summary.duplicates_estimate.similar }} {{ t('semelhantes') }})
        </p>
        <p v-if="preview.account_check?.similar_accounts?.length" class="text-sm text-warning-ink" role="status">
          ⚠ {{ t('Contas semelhantes já existentes:') }} {{ preview.account_check.similar_accounts.map((a) => a.name).join(', ') }}
        </p>
        <ul v-if="preview.summary.warnings?.length" class="space-y-1 text-sm text-warning-ink">
          <li v-for="code in preview.summary.warnings" :key="code" role="status">⚠ {{ warningLabel(code) }}</li>
        </ul>
        <div v-if="preview.samples" class="grid gap-2 sm:grid-cols-2 text-xs text-muted">
          <div>
            <p class="font-semibold text-ink-2">{{ t('Primeiros movimentos') }}</p>
            <ul><li v-for="(m, i) in preview.samples.first" :key="i">{{ m.date }} · {{ maskSensitiveText(m.description) }} · {{ formatSignedCents(m.amount) }}</li></ul>
          </div>
          <div>
            <p class="font-semibold text-ink-2">{{ t('Últimos movimentos') }}</p>
            <ul><li v-for="(m, i) in preview.samples.last" :key="i">{{ m.date }} · {{ maskSensitiveText(m.description) }} · {{ formatSignedCents(m.amount) }}</li></ul>
          </div>
        </div>
      </div>
      <p v-if="preview.statementPeriod" class="text-sm font-medium text-ink" role="status">{{ t('Período do extrato:') }} {{ preview.statementPeriod.start }} → {{ preview.statementPeriod.end }}</p>
      <p v-if="preview.warning" class="text-sm text-warning-ink" role="status">{{ backendText(preview.warning) }}</p>
      <p v-if="preview.detectedAccount" class="text-sm text-ink-2">{{ t('Conta detetada:') }} {{ preview.detectedAccount.suggested_name }} ({{ preview.detectedAccount.currency }})</p>
      <p v-if="preview.balanceValidation" class="text-sm" :class="preview.balanceValidation.ok ? 'text-positive-strong' : 'text-negative'" role="status">
        {{ preview.balanceValidation.ok ? t('Saldo inicial + movimentos confere com o saldo final.') : t('Saldo inicial + movimentos NÃO confere com o saldo final.') }}
      </p>
      <div v-if="preview.headers && preview.headers.length" class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label v-for="field in mappingFields" :key="field.key" class="flex min-w-0 flex-1 basis-48 flex-col gap-1 text-xs font-medium text-ink-2">
          {{ t(field.label) }}
          <select v-model.number="mapping[field.key]" class="min-h-11 rounded-lg border border-line-strong bg-surface px-2 py-1.5 text-sm text-ink" :disabled="busy">
            <option :value="undefined">{{ t('— nenhuma —') }}</option>
            <option v-for="(header, idx) in preview.headers" :key="idx" :value="idx">{{ header || t('Coluna {0}', [idx + 1]) }}</option>
          </select>
        </label>
        <label class="flex items-center gap-2 text-sm text-ink-2">
          <input v-model="mapping.invertSign" type="checkbox" class="h-4 w-4" :disabled="busy" /> {{ t('Inverter sinal dos valores') }} </label>
        <button type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-sm font-medium text-ink-2" :disabled="previewing" @click="runPreview(true)">
{{ t('Reanalisar com este mapeamento') }} </button>
        <label class="flex min-w-0 flex-1 basis-48 flex-col gap-1 text-xs font-medium text-ink-2">
{{ t('Guardar mapeamento como perfil (opcional)') }} <input v-model="saveProfileName" type="text" :placeholder="t('Ex.: Banco Exemplo CSV')" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-sm text-ink" />
        </label>
      </div>
      <div v-if="preview.preview && preview.preview.length" class="overflow-x-auto">
        <table class="w-full text-sm">
          <caption class="sr-only">{{ t('Primeiros movimentos detetados') }}</caption>
          <thead>
            <tr class="text-left text-xs text-muted">
              <SortableTh class="py-1 pr-3" column="date" :label="t('Data')" :active-key="previewSortKey" :direction="previewSortDir" @sort="togglePreviewSort" />
              <SortableTh class="py-1 pr-3" column="description" :label="t('Descrição')" :active-key="previewSortKey" :direction="previewSortDir" @sort="togglePreviewSort" />
              <SortableTh class="py-1" column="amount" align="right" :label="t('Valor')" :active-key="previewSortKey" :direction="previewSortDir" @sort="togglePreviewSort" />
            </tr>
          </thead>
          <tbody>
            <tr v-for="(movement, idx) in sortedPreview" :key="idx" class="border-t border-line">
              <td class="py-1 pr-3 text-ink-2">{{ movement.date }}</td>
              <td class="py-1 pr-3 text-ink">{{ maskSensitiveText(movement.description) }}</td>
              <td class="py-1 text-right tabular-nums text-ink">{{ formatSignedCents(movement.amount) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <div
      v-if="lastSummary"
      class="rounded-lg border p-3 text-sm"
      :class="summaryTone === 'error'
        ? 'bg-negative-soft border-negative-line text-negative'
        : summaryTone === 'warning'
          ? 'bg-warning-soft border-warning-line text-warning-ink'
          : 'bg-positive-soft border-positive-line text-positive-strong'"
      :role="summaryTone === 'error' ? 'alert' : 'status'"
    >
      <strong v-if="summaryTone === 'error'">{{ t('Nenhum ficheiro foi importado.') }}</strong>
      <strong v-else-if="summaryTone === 'warning'">{{ t('Importação parcial: alguns ficheiros falharam.') }}</strong>
      <span v-else>{{ t('Importação concluída:') }}</span>
      {{ lastSummary.importedCount }} {{ t('importados,') }} {{ lastSummary.quarantinedCount }} {{ t('em quarentena,') }} {{ lastSummary.skippedAlreadyInQuarantine }} {{ t('já conhecidos,') }} {{ lastSummary.ignoredLinesInFile }} {{ t('linhas ignoradas (') }}{{ lastSummary.totalParsed }} {{ t('movimentos lidos).') }}
      <p v-if="lastSummary.balance_check" class="mt-1">
        <template v-if="lastSummary.balance_check.matches">{{ t('Saldo do extrato confere com o saldo da conta.') }}</template>
        <template v-else>
{{ t('Atenção: saldo do extrato difere do saldo da conta em {0} (pode faltar histórico ou saldo inicial).', [formatCents(lastSummary.balance_check.difference)]) }} </template>
      </p>
    </div>
  </div>
</template>
