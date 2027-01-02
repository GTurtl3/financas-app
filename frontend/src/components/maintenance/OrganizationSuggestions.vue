<script setup>
// Imports
import { onMounted, ref } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { automationService } from '../../services/automationService.js';
import { formatLocaleNumber, formatSignedCents, formatDatePt, maskSensitiveText } from '../../utils/formatters.js';
import { DUPLICATE_THRESHOLDS, duplicateKey, countDuplicatesByThreshold } from '../../utils/duplicateSelection.js';
import { useBatchSelection } from '../../composables/useBatchSelection.js';
import { useSuggestionSelection } from '../../composables/useSuggestionSelection.js';
import UiBatchToolbar from '../ui/UiBatchToolbar.vue';
import { confirmDanger, confirmDialog } from '../../services/confirmDialog.js';

const { t } = useI18n();
const emit = defineEmits(['success', 'error', 'refresh']);

// Variables
const loading = ref(false);
const suggestions = ref([]);
const duplicates = ref([]);
const recurring = ref([]);
const status = ref('');
const totalSuggestions = ref(0);
const selectableSuggestions = ref(0);
const dupBusy = ref(false);
const lastDupBatchId = ref(null);
const dupSelection = useBatchSelection(() => duplicates.value, (d) => dupKey(d));
const selectedDups = dupSelection.selected;
const openRecurring = ref(new Set());
const cleanup = ref(null);
const cleanupBusy = ref(false);
const lastCleanupBatchId = ref(null);
const mergeTargetByGroup = ref({});
const {
  applying, selected, selectAllMode, excluded, selectedCount, applyAllCount,
  isSuggestionSelected, learn, lastBatchId, toggle, selectAllSuggestions,
  selectNoneSuggestions, selectHighConfidence, applySelected, applyAll, undoLast
} = useSuggestionSelection({ emit, suggestions, totalSuggestions, selectableSuggestions, status, load });

// Helper Methods
function periodicityLabel(value) { return { WEEKLY: t('Semanal'), MONTHLY: t('Mensal'), QUARTERLY: t('Trimestral'), YEARLY: t('Anual') }[value] || value; }
function reasonLabel(reason) {
  return {
    RULE: t('Regra explícita'),
    HISTORY: t('Histórico semelhante'),
    KNOWN_ENTITY: t('Entidade conhecida'),
    BRAND_HISTORY: t('Outras lojas da mesma marca'),
    PERSON_KEYWORD: t('Perfil detetado'),
    NAME_SIMILAR: t('Nome parecido'),
    NAME_PARTIAL: t('Nome parcial — confirmar'),
    TAG_HISTORY: t('Tag do histórico'),
    MBWAY: 'MB WAY',
    CASH_WITHDRAWAL: t('Levantamento'),
    TRANSFER_TEXT: t('Transferência')
  }[reason] || reason;
}

async function load(preserveStatus = false) {
  loading.value = true;
  try {
    const result = await automationService.getSuggestions();
    suggestions.value = result.suggestions || [];
    totalSuggestions.value = result.total_suggestions ?? suggestions.value.length;
    selectableSuggestions.value = result.selectable_suggestions ?? suggestions.value.filter((x) => x.confidence >= 0.8).length;
    duplicates.value = result.duplicates || [];
    selectedDups.value = new Set();
    recurring.value = result.recurring_candidates || [];
    selected.value = new Set(suggestions.value.filter((s) => s.confidence >= 0.8).map((s) => s.transaction_id));
    selectAllMode.value = false;
    excluded.value = new Set();
    if (!preserveStatus) status.value = t('{0} sugestões encontradas.', [totalSuggestions.value]);
  } catch (error) {
    emit('error', error.message);
  } finally {
    loading.value = false;
  }
}

function dupKey(d) { return duplicateKey(d); }
function selectAllDups() { dupSelection.selectAll(); }
function selectNoDups() { dupSelection.selectNone(); }
function selectDupsByThreshold(threshold) { dupSelection.selectWhere((d) => d.confidence >= threshold); }
function dupThresholdCount(threshold) { return countDuplicatesByThreshold(duplicates.value, threshold); }
function toggleDup(d, checked) { dupSelection.toggle(d, checked); }
async function dupAction(fn, message) {
  if (dupBusy.value) return;
  dupBusy.value = true;
  try {
    const result = await fn();
    if (result?.batch_id) lastDupBatchId.value = result.batch_id;
    selectedDups.value = new Set();
    await load(true);
    status.value = message;
    emit('success', message); emit('refresh');
  } catch (error) { emit('error', error.message); } finally { dupBusy.value = false; }
}
function keepBoth(d) {
  return dupAction(() => automationService.dismissDuplicate(d.transaction_ids), t('Par mantido. Não volta a aparecer.'));
}
async function deleteOne(d, deleteId) {
  const keepId = d.transaction_ids.find((id) => id !== deleteId);
  if (!await confirmDanger(t('Apagar este movimento duplicado? Podes desfazer depois.'))) return;
  return dupAction(() => automationService.resolveDuplicates([{ keep_id: keepId, delete_id: deleteId }]), t('Duplicado apagado. Podes desfazer.'));
}
async function keepBothSelected() {
  const pairs = duplicates.value.filter((d) => selectedDups.value.has(dupKey(d)))
    .map((d) => d.transaction_ids);
  if (!pairs.length) return;
  if (!await confirmDialog(t('Manter os dois em {0} pares selecionados? Não voltam a aparecer. Podes desfazer o lote.', [pairs.length]))) return;
  return dupAction(() => automationService.dismissDuplicates(pairs), t('{0} pares mantidos. Podes desfazer.', [pairs.length]));
}
async function deleteSelectedDups() {
  const chosen = duplicates.value.filter((d) => selectedDups.value.has(dupKey(d)));
  const items = chosen.map((d) => ({ keep_id: d.transaction_ids[0], delete_id: d.transaction_ids[1] }));
  if (!items.length) return;
  const below95 = chosen.filter((d) => d.confidence < 0.95).length;
  const message = below95
    ? t('Apagar {0} duplicados selecionados, incluindo {1} com confiança abaixo de 95% (mantém o primeiro de cada par)? Podes desfazer o lote.', [items.length, below95])
    : t('Apagar {0} duplicados de alta confiança (mantém o primeiro de cada par)? Podes desfazer o lote.', [items.length]);
  if (!await confirmDanger(message)) return;
  return dupAction(() => automationService.resolveDuplicates(items), t('{0} duplicados apagados. Podes desfazer.', [items.length]));
}
function undoDup() {
  if (!lastDupBatchId.value) return;
  const batchId = lastDupBatchId.value;
  lastDupBatchId.value = null;
  return dupAction(() => automationService.undoDuplicateAction(batchId), t('Ação desfeita.'));
}
function toggleRecurring(keyword) {
  const next = new Set(openRecurring.value);
  if (next.has(keyword)) next.delete(keyword); else next.add(keyword);
  openRecurring.value = next;
}
function createRecurring(r) {
  return dupAction(() => automationService.createRecurringCandidate(r.keyword), t('Recorrente criado. Vê em Mais → Planeamento.'));
}
function dismissRecurring(r) {
  return dupAction(() => automationService.dismissRecurring(r.keyword), t('Candidato ignorado. Não volta a aparecer.'));
}

async function loadCleanup() {
  if (cleanupBusy.value) return;
  cleanupBusy.value = true;
  try { cleanup.value = await automationService.getCleanupReport(); }
  catch (error) { emit('error', error.message); }
  finally { cleanupBusy.value = false; }
}
async function cleanupAction(fn, message) {
  if (cleanupBusy.value) return;
  cleanupBusy.value = true;
  try {
    const result = await fn();
    if (result?.batch_id) lastCleanupBatchId.value = result.batch_id;
    await loadCleanup();
    await load(true);
    status.value = message;
    emit('success', message); emit('refresh');
  } catch (error) { emit('error', error.message); }
  finally { cleanupBusy.value = false; }
}
async function mergeSimilarAccount(group) {
  const targetId = mergeTargetByGroup.value[`acc-${group.target_id}`] || group.target_id;
  const sourceIds = group.items.map((x) => x.id).filter((id) => id !== targetId);
  const target = group.items.find((x) => x.id === targetId);
  try {
    const preview = await automationService.mergeAccounts(
      { target_id: targetId, source_ids: sourceIds, preview: true });
    if (!await confirmDanger(t('Fundir {0} conta(s) em {1}? Movimentos: {2}. Podes desfazer depois.',
      [sourceIds.length, target?.name || group.name, preview.totals?.movements || 0]))) return;
  } catch (error) { emit('error', error.message); return; }
  return cleanupAction(() => automationService.mergeAccounts(
    { target_id: targetId, source_ids: sourceIds }), t('Contas fundidas. Podes desfazer.'));
}
async function mergeAccount(o) {
  if (!await confirmDanger(t('Fundir a conta {0} em {1}? Os movimentos passam para {1} e {0} é removida. Podes desfazer depois.', [o.source_name, o.target_name]))) return;
  return cleanupAction(() => automationService.mergeAccounts({
    source_id: o.source_id, target_id: o.target_id, expected_source_transactions: o.source_transactions
  }), t('Contas fundidas. Podes desfazer.'));
}
async function resolveExact() {
  const n = cleanup.value?.exact_duplicates?.removable || 0;
  if (!n || !await confirmDanger(t('Remover {0} duplicados exatos (mantém um de cada grupo)? Podes desfazer o lote.', [n]))) return;
  return cleanupAction(async () => {
    const result = await automationService.resolveExactDuplicates({ confirm: true, expected_removable: n });
    return { ...result, message: t('{0} duplicados exatos removidos. Podes desfazer.', [result.deleted]) };
  }, t('{0} duplicados exatos removidos. Podes desfazer.', [n]));
}
async function cleanRules() {
  const items = (cleanup.value?.duplicate_rules || []).filter((g) => !g.conflict).map((g) => ({ keep_id: g.keep_id }));
  if (!items.length || !await confirmDanger(t('Remover regras duplicadas sem conflito? Podes desfazer.'))) return;
  return cleanupAction(() => automationService.cleanupRules({ items }), t('{0} regras duplicadas removidas. Podes desfazer.', [items.length]));
}
async function cleanUnusedRules() {
  const n = cleanup.value?.unused_rules?.count || 0;
  if (!n || !await confirmDanger(t('Remover {0} regras sem uso (não correspondem a nenhum movimento)? Podes desfazer.', [n]))) return;
  return cleanupAction(async () => {
    const result = await automationService.cleanupRules({ unused: true, confirm: true, expected_count: n });
    return { ...result, message: t('{0} regras sem uso removidas. Podes desfazer.', [result.deleted]) };
  }, t('{0} regras sem uso removidas. Podes desfazer.', [n]));
}
async function mergePerson(group) {
  const targetId = mergeTargetByGroup.value[group.target_id] || group.target_id;
  const sourceIds = group.people.map((x) => x.id).filter((id) => id !== targetId);
  const target = group.people.find((x) => x.id === targetId);
  try {
    const preview = await automationService.mergePeople(
      { target_id: targetId, source_ids: sourceIds, preview: true });
    const tot = preview.totals || {};
    if (!await confirmDanger(t('Fundir {0} perfil(is) em {1}? Movimentos: {2} · Dívidas: {3} · Aliases: {4} · Regras: {5}. Podes desfazer depois.',
      [sourceIds.length, target?.name || group.name, tot.movements || 0, tot.debts || 0, tot.aliases || 0, tot.rules || 0]))) return;
  } catch (error) { emit('error', error.message); return; }
  return cleanupAction(() => automationService.mergePeople(
    { target_id: targetId, source_ids: sourceIds }), t('Perfis fundidos. Podes desfazer.'));
}
async function mergeNamed(kind, group, sourceId) {
  if (group.conflict) { emit('error', t('Conflito detetado: revê antes de fundir.')); return; }
  if (!await confirmDanger(t('Fundir o duplicado em {0}? Podes desfazer depois.', [group.name]))) return;
  const fn = kind === 'category' ? automationService.mergeCategories : automationService.mergeTags;
  return cleanupAction(() => fn({ source_id: sourceId, target_id: group.target_id }), t('Fundido. Podes desfazer.'));
}
function undoCleanup() {
  if (!lastCleanupBatchId.value) return;
  const batchId = lastCleanupBatchId.value;
  lastCleanupBatchId.value = null;
  return cleanupAction(() => automationService.undoCleanupAction(batchId), t('Ação desfeita.'));
}

onMounted(async () => {
  await load();
  // Atalho de Pessoas & Entidades: abre direto na análise de duplicados.
  if (window.location.hash === '#unificar-perfis') {
    await loadCleanup();
    document.getElementById('unificar-perfis')?.scrollIntoView({ block: 'start' });
  }
});
</script>

<template>
  <section class="card p-5" aria-labelledby="org-suggestions-title">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 id="org-suggestions-title" class="text-base font-bold text-ink">{{ t('Sugestões de organização') }}</h3>
        <p class="mt-1 text-sm text-muted">{{ t('Nada é aplicado sem confirmares, exceto regras explícitas criadas por ti.') }}</p>
      </div>
      <button type="button" class="btn-secondary" :disabled="loading" @click="() => load()">
        {{ loading ? t('A carregar...') : t('Atualizar sugestões') }}
      </button>
    </div>

    <p v-if="status" class="mt-3 text-sm font-medium text-ink" role="status" aria-live="polite">{{ status }}</p>
    <p v-if="totalSuggestions > suggestions.length" class="mt-1 text-sm text-muted">{{ t('A mostrar {0} de {1} sugestões. Aplica este lote para ver as seguintes.', [suggestions.length, totalSuggestions]) }}</p>

    <div v-if="suggestions.length" class="mt-4 space-y-3">
      <div class="flex flex-wrap items-center gap-3">
        <label class="flex min-h-11 items-center gap-2 text-sm text-ink">
          <input v-model="learn" type="checkbox" class="h-5 w-5" />
          {{ t('Aprender como regra para o futuro') }}
        </label>
        <button type="button" class="btn-secondary" :disabled="applying" @click="selectAllSuggestions">{{ t('Selecionar todas ({0})', [totalSuggestions]) }}</button>
        <button type="button" class="btn-secondary" :disabled="applying || selectedCount === 0" @click="selectNoneSuggestions">{{ t('Selecionar nenhuma') }}</button>
        <button type="button" class="btn-secondary" :disabled="applying" @click="selectHighConfidence">{{ t('Selecionar ≥ 80%') }}</button>
        <button type="button" class="btn-primary" :disabled="applying || selectedCount === 0" @click="applySelected">
          {{ t('Aplicar selecionadas ({0})', [selectedCount]) }}
        </button>
        <button v-if="totalSuggestions > suggestions.length" type="button" class="btn-secondary" :disabled="applying || applyAllCount === 0" @click="applyAll">{{ t('Aplicar todas as selecionáveis ({0})', [applyAllCount]) }}</button>
        <button v-if="lastBatchId" type="button" class="btn-secondary" :disabled="applying" @click="undoLast">{{ t('Desfazer lote') }}</button>
      </div>

      <ul class="divide-y divide-line" :aria-label="t('Sugestões de organização')">
        <li v-for="s in suggestions" :key="s.transaction_id" class="py-3">
          <label class="flex min-h-11 cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              class="mt-1 h-5 w-5 shrink-0"
              :checked="isSuggestionSelected(s)"
              :aria-label="t('Selecionar sugestão para {0}', [maskSensitiveText(s.description)])"
              @change="toggle(s.transaction_id, $event.target.checked)"
            />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm font-semibold text-ink">{{ maskSensitiveText(s.description) }}</span>
              <span class="block text-xs text-muted">
                {{ formatDatePt(s.date) }} · {{ formatSignedCents(s.amount) }} ·
                {{ t('Confiança {0}%', [formatLocaleNumber(s.confidence * 100, 0)]) }} ·
                {{ s.reasons.map(reasonLabel).join(', ') }}
              </span>
              <span class="mt-1 block text-sm text-ink-2">
                <template v-if="s.category_name">{{ t('Categoria') }}: <strong>{{ maskSensitiveText(s.category_name) }}</strong></template>
                <template v-if="s.person_name"> · {{ t('Perfil') }}: <strong>{{ s.person_name }}</strong></template>
                <template v-if="s.tag_names.length"> · {{ t('Tags') }}: <strong>{{ s.tag_names.join(', ') }}</strong></template>
              </span>
            </span>
          </label>
        </li>
      </ul>
    </div>
    <p v-else-if="!loading" class="mt-4 text-sm text-muted">{{ t('Sem sugestões de organização de momento.') }}</p>

    <div v-if="duplicates.length" class="mt-5">
      <h4 class="text-sm font-bold text-ink">{{ t('Possíveis duplicados ({0})', [duplicates.length]) }}</h4>
      <p class="mt-1 text-sm text-muted">{{ t('Revê cada par: mantém os dois ou apaga um. Nada é apagado automaticamente.') }}</p>
      <UiBatchToolbar class="mt-2" :total="duplicates.length" :selected-count="selectedDups.size" :busy="dupBusy"
        :thresholds="DUPLICATE_THRESHOLDS.map((threshold) => ({ value: threshold, label: t('Selecionar ≥ {0}%', [Math.round(threshold * 100)]), count: dupThresholdCount(threshold) }))"
        @select-all="selectAllDups" @select-none="selectNoDups" @select-threshold="selectDupsByThreshold">
        <button type="button" class="btn-secondary" :disabled="dupBusy || selectedDups.size === 0" @click="keepBothSelected">
          {{ t('Manter os dois selecionados ({0})', [selectedDups.size]) }}
        </button>
        <button type="button" class="btn-primary" :disabled="dupBusy || selectedDups.size === 0" @click="deleteSelectedDups">
          {{ t('Apagar selecionados ({0})', [selectedDups.size]) }}
        </button>
        <button v-if="lastDupBatchId" type="button" class="btn-secondary" :disabled="dupBusy" @click="undoDup">{{ t('Desfazer') }}</button>
      </UiBatchToolbar>
      <ul class="mt-3 space-y-3">
        <li v-for="d in duplicates" :key="dupKey(d)" class="rounded-lg border border-line p-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-sm font-semibold text-ink">{{ maskSensitiveText(d.description) }} · {{ formatSignedCents(d.amount) }}</span>
            <span class="text-xs text-muted">{{ t('Confiança {0}%', [formatLocaleNumber(d.confidence * 100, 0)]) }}</span>
          </div>
          <ul class="mt-2 space-y-2">
            <li v-for="tx in d.transactions" :key="tx.id" class="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
              <span>
                {{ formatDatePt(tx.date) }} · {{ maskSensitiveText(tx.description) }}
                <template v-if="maskSensitiveText(tx.account_name)"> · {{ maskSensitiveText(tx.account_name) }}</template>
                <template v-if="tx.category_name"> · {{ maskSensitiveText(tx.category_name) }}</template>
                <template v-if="tx.person_name"> · {{ tx.person_name }}</template>
              </span>
              <button type="button" class="btn-secondary" :disabled="dupBusy" @click="deleteOne(d, tx.id)">{{ t('Apagar este') }}</button>
            </li>
          </ul>
          <div class="mt-2 flex flex-wrap items-center gap-3">
            <button type="button" class="btn-secondary" :disabled="dupBusy" @click="keepBoth(d)">{{ t('Manter os dois') }}</button>
            <label class="flex min-h-11 items-center gap-2 text-sm text-ink">
              <input type="checkbox" class="h-5 w-5" :checked="selectedDups.has(dupKey(d))" @change="toggleDup(d, $event.target.checked)" />
              {{ t('Incluir no lote (apaga o segundo)') }}
            </label>
          </div>
        </li>
      </ul>
    </div>
    <div v-else-if="lastDupBatchId" class="mt-5">
      <button type="button" class="btn-secondary" :disabled="dupBusy" @click="undoDup">{{ t('Desfazer') }}</button>
    </div>

    <div v-if="recurring.length" class="mt-5">
      <h4 class="text-sm font-bold text-ink">{{ t('Recorrentes e subscrições detetadas ({0})', [recurring.length]) }}</h4>
      <ul class="mt-3 space-y-3">
        <li v-for="r in recurring" :key="r.keyword" class="rounded-lg border border-line p-3">
          <span class="block text-sm font-semibold text-ink">{{ maskSensitiveText(r.description) }} · {{ formatSignedCents(r.amount) }}</span>
          <span class="block text-xs text-muted">
            {{ periodicityLabel(r.periodicity) }} · {{ r.count }} {{ t('movimentos') }} ·
            {{ r.is_subscription ? t('provável subscrição') : t('provável recorrente') }} ·
            {{ t('Confiança {0}%', [formatLocaleNumber(r.confidence * 100, 0)]) }} · {{ t('último') }} {{ formatDatePt(r.last_date) }}
            <template v-if="r.variable_amount"> · {{ t('valor variável entre {0} e {1}', [formatSignedCents(r.amount_max), formatSignedCents(r.amount_min)]) }}</template>
          </span>
          <div class="mt-2 flex flex-wrap gap-2">
            <button type="button" class="btn-primary" :disabled="dupBusy" @click="createRecurring(r)">{{ t('Criar recorrente') }}</button>
            <button type="button" class="btn-secondary" :aria-expanded="openRecurring.has(r.keyword)" @click="toggleRecurring(r.keyword)">
              {{ openRecurring.has(r.keyword) ? t('Esconder movimentos') : t('Ver movimentos') }}
            </button>
            <button type="button" class="btn-secondary" :disabled="dupBusy" @click="dismissRecurring(r)">{{ t('Ignorar') }}</button>
          </div>
          <ul v-if="openRecurring.has(r.keyword)" class="mt-2 space-y-1 text-sm text-muted">
            <li v-for="tx in r.transactions" :key="tx.id">
              {{ formatDatePt(tx.date) }} · {{ maskSensitiveText(tx.description) }} · {{ formatSignedCents(tx.amount) }}
            </li>
          </ul>
        </li>
      </ul>
    </div>

    <div id="unificar-perfis" class="mt-6 scroll-mt-24 border-t border-line pt-5">
      <h4 class="text-sm font-bold text-ink">{{ t('Limpeza assistida') }}</h4>
      <p class="mt-1 text-sm text-muted">{{ t('Contas provavelmente duplicadas, regras/pessoas repetidas e duplicados exatos. Nada é apagado ou fundido sem confirmares; tudo pode ser desfeito.') }}</p>
      <div class="mt-2 flex flex-wrap gap-2">
        <button type="button" class="btn-secondary" :disabled="cleanupBusy" @click="loadCleanup">
          {{ cleanupBusy ? t('A analisar...') : t('Analisar limpeza') }}
        </button>
        <button v-if="lastCleanupBatchId" type="button" class="btn-secondary" :disabled="cleanupBusy" @click="undoCleanup">{{ t('Desfazer') }}</button>
      </div>
      <template v-if="cleanup">
        <ul v-if="cleanup.account_overlaps.length" class="mt-3 space-y-3">
          <li v-for="o in cleanup.account_overlaps" :key="`${o.source_id}-${o.target_id}`" class="rounded-lg border border-line p-3">
            <span class="block text-sm text-ink">{{ t('Conta {0} parece duplicar {1}: {2} de {3} movimentos iguais ({4}%).', [o.source_name, o.target_name, o.shared_transactions, o.source_transactions, o.overlap_percent]) }}</span>
            <button type="button" class="btn-primary mt-2" :disabled="cleanupBusy" @click="mergeAccount(o)">
              {{ t('Fundir {0} em {1}', [o.source_name, o.target_name]) }}
            </button>
          </li>
        </ul>
        <div v-if="cleanup.exact_duplicates.removable" class="mt-3 flex flex-wrap items-center gap-3">
          <span class="text-sm text-ink">{{ t('Duplicados exatos: {0} grupos, {1} movimentos removíveis.', [cleanup.exact_duplicates.groups, cleanup.exact_duplicates.removable]) }}</span>
          <button type="button" class="btn-secondary" :disabled="cleanupBusy" @click="resolveExact">
            {{ t('Remover duplicados exatos ({0})', [cleanup.exact_duplicates.removable]) }}
          </button>
        </div>
        <div v-if="cleanup.duplicate_rules.length" class="mt-3">
          <h5 class="text-sm font-semibold text-ink">{{ t('Regras duplicadas ({0})', [cleanup.duplicate_rules.length]) }}</h5>
          <ul class="mt-1 space-y-1 text-sm text-muted">
            <li v-for="g in cleanup.duplicate_rules.slice(0, 10)" :key="g.keep_id">
              {{ g.keyword }} × {{ g.rule_ids.length }}<template v-if="g.conflict"> · {{ t('conflito de resultados') }}</template>
            </li>
          </ul>
          <button type="button" class="btn-secondary mt-2" :disabled="cleanupBusy" @click="cleanRules">{{ t('Limpar duplicadas sem conflito') }}</button>
        </div>
        <div v-if="cleanup.unused_rules?.count" class="mt-3">
          <h5 class="text-sm font-semibold text-ink">{{ t('Regras sem uso ({0})', [cleanup.unused_rules.count]) }}</h5>
          <p class="mt-1 text-sm text-muted">{{ cleanup.unused_rules.sample.join(' · ') }}</p>
          <button type="button" class="btn-secondary mt-2" :disabled="cleanupBusy" @click="cleanUnusedRules">{{ t('Limpar regras sem uso') }}</button>
        </div>
        <div v-if="cleanup.duplicate_people.length" class="mt-3">
          <h5 class="text-sm font-semibold text-ink">{{ t('Perfis duplicados ({0})', [cleanup.duplicate_people.length]) }}</h5>
          <ul class="mt-2 space-y-2">
            <li v-for="g in cleanup.duplicate_people.slice(0, 10)" :key="g.target_id" class="flex flex-wrap items-center gap-2 text-sm text-ink">
              <span>{{ t('semelhança {0}%', [formatLocaleNumber((g.similarity || 1) * 100, 0)]) }}<template v-if="g.conflict"> · {{ t('conflito de tipos') }}</template></span>
              <label v-for="person in g.people" :key="person.id" class="flex items-center gap-1">
                <input type="radio" :name="`merge-target-${g.target_id}`"
                  :checked="(mergeTargetByGroup[g.target_id] || g.target_id) === person.id"
                  @change="mergeTargetByGroup[g.target_id] = person.id" />
                {{ person.name }} ({{ person.transactions }})
              </label>
              <button type="button" class="btn-secondary" :disabled="cleanupBusy || g.conflict" @click="mergePerson(g)">
                {{ t('Unificar perfis') }}
              </button>
            </li>
          </ul>
        </div>
        <div v-for="section in [
          { key: 'duplicate_categories', title: t('Categorias duplicadas ({0})', [cleanup.duplicate_categories?.length || 0]), kind: 'category' },
          { key: 'duplicate_tags', title: t('Tags duplicadas ({0})', [cleanup.duplicate_tags?.length || 0]), kind: 'tag' }
        ]" :key="section.key">
          <div v-if="cleanup[section.key]?.length" class="mt-3">
            <h5 class="text-sm font-semibold text-ink">{{ section.title }}</h5>
            <ul class="mt-2 space-y-2">
              <li v-for="g in cleanup[section.key].slice(0, 10)" :key="g.target_id" class="flex flex-wrap items-center gap-2 text-sm text-ink">
                <span>{{ g.items.map((i) => i.name).join(' ≈ ') }} · {{ t('semelhança {0}%', [formatLocaleNumber(g.similarity * 100, 0)]) }}<template v-if="g.conflict"> · {{ t('conflito') }}</template></span>
                <button v-for="sourceId in g.source_ids" :key="sourceId" type="button" class="btn-secondary" :disabled="cleanupBusy || g.conflict" @click="mergeNamed(section.kind, g, sourceId)">
                  {{ t('Fundir em {0}', [g.name]) }}
                </button>
              </li>
            </ul>
          </div>
        </div>
        <div v-if="cleanup.similar_accounts?.length" class="mt-3">
          <h5 class="text-sm font-semibold text-ink">{{ t('Contas com nomes parecidos ({0})', [cleanup.similar_accounts.length]) }}</h5>
          <ul class="mt-2 space-y-2">
            <li v-for="g in cleanup.similar_accounts.slice(0, 10)" :key="g.target_id" class="flex flex-wrap items-center gap-2 text-sm text-ink">
              <span>{{ t('semelhança {0}%', [formatLocaleNumber(g.similarity * 100, 0)]) }}<template v-if="g.conflict"> · {{ t('conflito de moeda') }}</template></span>
              <label v-for="item in g.items" :key="item.id" class="flex items-center gap-1">
                <input type="radio" :name="`merge-account-${g.target_id}`"
                  :checked="(mergeTargetByGroup[`acc-${g.target_id}`] || g.target_id) === item.id"
                  @change="mergeTargetByGroup[`acc-${g.target_id}`] = item.id" />
                {{ item.name }} ({{ item.transactions }})
              </label>
              <button type="button" class="btn-secondary" :disabled="cleanupBusy || g.conflict" @click="mergeSimilarAccount(g)">
                {{ t('Unificar contas') }}
              </button>
            </li>
          </ul>
        </div>
        <p v-if="!cleanup.account_overlaps.length && !cleanup.exact_duplicates.removable && !cleanup.duplicate_rules.length && !cleanup.unused_rules?.count && !cleanup.duplicate_people.length && !cleanup.duplicate_categories?.length && !cleanup.duplicate_tags?.length && !cleanup.similar_accounts?.length" class="mt-3 text-sm text-muted">
          {{ t('Sem problemas de limpeza detetados.') }}
        </p>
      </template>
    </div>
  </section>
</template>
