<script setup>
// Imports
import { computed, onMounted, ref } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { automationService } from '../../services/automationService.js';
import { formatLocaleNumber, formatSignedCents, formatDatePt } from '../../utils/formatters.js';
import { DUPLICATE_THRESHOLDS, duplicateKey, selectDuplicatesByThreshold, countDuplicatesByThreshold } from '../../utils/duplicateSelection.js';

const { t } = useI18n();
const emit = defineEmits(['success', 'error', 'refresh']);

// Variables
const loading = ref(false);
const applying = ref(false);
const suggestions = ref([]);
const duplicates = ref([]);
const recurring = ref([]);
const selected = ref(new Set());
const selectAllMode = ref(false);
const excluded = ref(new Set());
const selectedCount = computed(() => selectAllMode.value ? Math.max(totalSuggestions.value - excluded.value.size, 0) : selected.value.size);
const lowConfidenceCount = computed(() => Math.max(totalSuggestions.value - selectableSuggestions.value, 0));
// O botão "aplicar todas as selecionáveis" tem de contar o que realmente
// aplica: selecionáveis menos as desselecionadas visíveis (confiança ≥ 80%).
const deselectedSelectableIds = computed(() => suggestions.value.filter((x) => x.confidence >= 0.8 && !isSuggestionSelected(x)).map((x) => x.transaction_id));
const applyAllCount = computed(() => Math.max(selectableSuggestions.value - deselectedSelectableIds.value.length, 0));
const isSuggestionSelected = (s) => selectAllMode.value ? !excluded.value.has(s.transaction_id) : selected.value.has(s.transaction_id);
const learn = ref(false); // opt-in: evitar explosão de regras aprendidas
const lastBatchId = ref(null);
const status = ref('');
const totalSuggestions = ref(0);
const selectableSuggestions = ref(0);
const dupBusy = ref(false);
const lastDupBatchId = ref(null);
const selectedDups = ref(new Set());
const openRecurring = ref(new Set());
const cleanup = ref(null);
const cleanupBusy = ref(false);
const lastCleanupBatchId = ref(null);

// Helper Methods
function periodicityLabel(value) { return { WEEKLY: t('Semanal'), MONTHLY: t('Mensal'), QUARTERLY: t('Trimestral'), YEARLY: t('Anual') }[value] || value; }
function reasonLabel(reason) {
  return {
    RULE: t('Regra explícita'),
    HISTORY: t('Histórico semelhante'),
    KNOWN_ENTITY: t('Entidade conhecida'),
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

function toggle(id, checked) {
  if (selectAllMode.value) {
    const next = new Set(excluded.value);
    if (checked) next.delete(id); else next.add(id);
    excluded.value = next;
    return;
  }
  const next = new Set(selected.value);
  if (checked) next.add(id); else next.delete(id);
  selected.value = next;
}
function selectAllSuggestions() {
  selectAllMode.value = true;
  excluded.value = new Set();
  selected.value = new Set(suggestions.value.map((s) => s.transaction_id));
}
function selectNoneSuggestions() {
  selectAllMode.value = false;
  excluded.value = new Set();
  selected.value = new Set();
}
function selectHighConfidence() {
  selectAllMode.value = false;
  excluded.value = new Set();
  selected.value = new Set(suggestions.value.filter((s) => s.confidence >= 0.8).map((s) => s.transaction_id));
}

async function applySelected() {
  if (applying.value) return;
  if (selectAllMode.value) {
    const expected = selectedCount.value;
    if (!expected) return;
    if (lowConfidenceCount.value > 0 && !window.confirm(t('Aplicar {0} sugestões, incluindo {1} com confiança abaixo de 80%? Podes desfazer o lote.', [expected, lowConfidenceCount.value]))) return;
    applying.value = true;
    try {
      const result = await automationService.applySuggestions({ apply_all: true, min_confidence: 0, excluded_ids: [...excluded.value], expected_total: expected, learn: learn.value });
      lastBatchId.value = result.batch_id;
      await load(true);
      status.value = t('{0} sugestões aplicadas. Restam {1}.', [result.applied, totalSuggestions.value]);
      emit('success', status.value); emit('refresh');
    } catch (error) { emit('error', error.message); } finally { applying.value = false; }
    return;
  }
  const items = suggestions.value.filter((s) => selected.value.has(s.transaction_id));
  if (!items.length) return;
  const low = items.filter((s) => s.confidence < 0.8).length;
  if (low > 0 && !window.confirm(t('Aplicar {0} sugestões, incluindo {1} com confiança abaixo de 80%? Podes desfazer o lote.', [items.length, low]))) return;
  applying.value = true;
  try {
    const result = await automationService.applySuggestions({ items, learn: learn.value });
    lastBatchId.value = result.batch_id;
    await load(true);
    status.value = t('{0} sugestões aplicadas. Restam {1}.', [result.applied, totalSuggestions.value]);
    emit('success', status.value);
    emit('refresh');
  } catch (error) {
    emit('error', error.message);
  } finally {
    applying.value = false;
  }
}

async function applyAll() {
  if (applying.value) return;
  const excluded = deselectedSelectableIds.value;
  const expected = applyAllCount.value;
  if (!expected) return;
  if (!window.confirm(t('Aplicar {0} sugestões selecionáveis (confiança ≥ 80%)? Podes desfazer o lote.', [expected]))) return;
  applying.value = true;
  try {
    const result = await automationService.applySuggestions({ apply_all: true, min_confidence: 0.8, excluded_ids: excluded, expected_total: expected, learn: learn.value });
    lastBatchId.value = result.batch_id;
    await load(true);
    status.value = t('{0} sugestões aplicadas. Restam {1}.', [result.applied, totalSuggestions.value]);
    emit('success', status.value); emit('refresh');
  } catch (error) { emit('error', error.message); } finally { applying.value = false; }
}

async function undoLast() {
  if (!lastBatchId.value || applying.value) return;
  applying.value = true;
  try {
    await automationService.undoBatch(lastBatchId.value);
    lastBatchId.value = null;
    status.value = t('Ação desfeita.');
    await load(true);
    emit('success', status.value);
    emit('refresh');
  } catch (error) {
    emit('error', error.message);
  } finally { applying.value = false; }
}

function dupKey(d) { return duplicateKey(d); }
function selectAllDups() { selectedDups.value = selectDuplicatesByThreshold(duplicates.value, null); }
function selectNoDups() { selectedDups.value = new Set(); }
function selectDupsByThreshold(threshold) { selectedDups.value = selectDuplicatesByThreshold(duplicates.value, threshold); }
function dupThresholdCount(threshold) { return countDuplicatesByThreshold(duplicates.value, threshold); }
function toggleDup(d, checked) {
  const next = new Set(selectedDups.value);
  if (checked) next.add(dupKey(d)); else next.delete(dupKey(d));
  selectedDups.value = next;
}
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
function deleteOne(d, deleteId) {
  const keepId = d.transaction_ids.find((id) => id !== deleteId);
  if (!window.confirm(t('Apagar este movimento duplicado? Podes desfazer depois.'))) return;
  return dupAction(() => automationService.resolveDuplicates([{ keep_id: keepId, delete_id: deleteId }]), t('Duplicado apagado. Podes desfazer.'));
}
function keepBothSelected() {
  const pairs = duplicates.value.filter((d) => selectedDups.value.has(dupKey(d)))
    .map((d) => d.transaction_ids);
  if (!pairs.length) return;
  if (!window.confirm(t('Manter os dois em {0} pares selecionados? Não voltam a aparecer. Podes desfazer o lote.', [pairs.length]))) return;
  return dupAction(() => automationService.dismissDuplicates(pairs), t('{0} pares mantidos. Podes desfazer.', [pairs.length]));
}
function deleteSelectedDups() {
  const chosen = duplicates.value.filter((d) => selectedDups.value.has(dupKey(d)));
  const items = chosen.map((d) => ({ keep_id: d.transaction_ids[0], delete_id: d.transaction_ids[1] }));
  if (!items.length) return;
  const below95 = chosen.filter((d) => d.confidence < 0.95).length;
  const message = below95
    ? t('Apagar {0} duplicados selecionados, incluindo {1} com confiança abaixo de 95% (mantém o primeiro de cada par)? Podes desfazer o lote.', [items.length, below95])
    : t('Apagar {0} duplicados de alta confiança (mantém o primeiro de cada par)? Podes desfazer o lote.', [items.length]);
  if (!window.confirm(message)) return;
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
function mergeAccount(o) {
  if (!window.confirm(t('Fundir a conta {0} em {1}? Os movimentos passam para {1} e {0} é removida. Podes desfazer depois.', [o.source_name, o.target_name]))) return;
  return cleanupAction(() => automationService.mergeAccounts({
    source_id: o.source_id, target_id: o.target_id, expected_source_transactions: o.source_transactions
  }), t('Contas fundidas. Podes desfazer.'));
}
function resolveExact() {
  const n = cleanup.value?.exact_duplicates?.removable || 0;
  if (!n || !window.confirm(t('Remover {0} duplicados exatos (mantém um de cada grupo)? Podes desfazer o lote.', [n]))) return;
  return cleanupAction(async () => {
    const result = await automationService.resolveExactDuplicates({ confirm: true, expected_removable: n });
    return { ...result, message: t('{0} duplicados exatos removidos. Podes desfazer.', [result.deleted]) };
  }, t('{0} duplicados exatos removidos. Podes desfazer.', [n]));
}
function cleanRules() {
  const items = (cleanup.value?.duplicate_rules || []).filter((g) => !g.conflict).map((g) => ({ keep_id: g.keep_id }));
  if (!items.length || !window.confirm(t('Remover regras duplicadas sem conflito? Podes desfazer.'))) return;
  return cleanupAction(() => automationService.cleanupRules({ items }), t('{0} regras duplicadas removidas. Podes desfazer.', [items.length]));
}
function cleanUnusedRules() {
  const n = cleanup.value?.unused_rules?.count || 0;
  if (!n || !window.confirm(t('Remover {0} regras sem uso (não correspondem a nenhum movimento)? Podes desfazer.', [n]))) return;
  return cleanupAction(async () => {
    const result = await automationService.cleanupRules({ unused: true, confirm: true, expected_count: n });
    return { ...result, message: t('{0} regras sem uso removidas. Podes desfazer.', [result.deleted]) };
  }, t('{0} regras sem uso removidas. Podes desfazer.', [n]));
}
function mergePerson(group, sourceId) {
  if (!window.confirm(t('Fundir o perfil duplicado em {0}? Podes desfazer depois.', [group.name]))) return;
  return cleanupAction(() => automationService.mergePeople({ source_id: sourceId, target_id: group.target_id }), t('Perfis fundidos. Podes desfazer.'));
}
function mergeNamed(kind, group, sourceId) {
  if (group.conflict) { emit('error', t('Conflito detetado: revê antes de fundir.')); return; }
  if (!window.confirm(t('Fundir o duplicado em {0}? Podes desfazer depois.', [group.name]))) return;
  const fn = kind === 'category' ? automationService.mergeCategories : automationService.mergeTags;
  return cleanupAction(() => fn({ source_id: sourceId, target_id: group.target_id }), t('Fundido. Podes desfazer.'));
}
function undoCleanup() {
  if (!lastCleanupBatchId.value) return;
  const batchId = lastCleanupBatchId.value;
  lastCleanupBatchId.value = null;
  return cleanupAction(() => automationService.undoCleanupAction(batchId), t('Ação desfeita.'));
}

onMounted(() => load());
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
              :aria-label="t('Selecionar sugestão para {0}', [s.description])"
              @change="toggle(s.transaction_id, $event.target.checked)"
            />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm font-semibold text-ink">{{ s.description }}</span>
              <span class="block text-xs text-muted">
                {{ formatDatePt(s.date) }} · {{ formatSignedCents(s.amount) }} ·
                {{ t('Confiança {0}%', [formatLocaleNumber(s.confidence * 100, 0)]) }} ·
                {{ s.reasons.map(reasonLabel).join(', ') }}
              </span>
              <span class="mt-1 block text-sm text-ink-2">
                <template v-if="s.category_name">{{ t('Categoria') }}: <strong>{{ s.category_name }}</strong></template>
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
      <div class="mt-2 flex flex-wrap gap-2">
        <button type="button" class="btn-secondary" :disabled="dupBusy" @click="selectAllDups">{{ t('Selecionar todas ({0})', [duplicates.length]) }}</button>
        <button type="button" class="btn-secondary" :disabled="dupBusy || selectedDups.size === 0" @click="selectNoDups">{{ t('Selecionar nenhuma') }}</button>
        <button v-for="threshold in DUPLICATE_THRESHOLDS" :key="threshold" type="button" class="btn-secondary" :disabled="dupBusy || dupThresholdCount(threshold) === 0" @click="selectDupsByThreshold(threshold)">
          {{ t('Selecionar ≥ {0}% ({1})', [Math.round(threshold * 100), dupThresholdCount(threshold)]) }}
        </button>
        <button type="button" class="btn-secondary" :disabled="dupBusy || selectedDups.size === 0" @click="keepBothSelected">
          {{ t('Manter os dois selecionados ({0})', [selectedDups.size]) }}
        </button>
        <button type="button" class="btn-primary" :disabled="dupBusy || selectedDups.size === 0" @click="deleteSelectedDups">
          {{ t('Apagar selecionados ({0})', [selectedDups.size]) }}
        </button>
        <button v-if="lastDupBatchId" type="button" class="btn-secondary" :disabled="dupBusy" @click="undoDup">{{ t('Desfazer') }}</button>
      </div>
      <ul class="mt-3 space-y-3">
        <li v-for="d in duplicates" :key="dupKey(d)" class="rounded-lg border border-line p-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-sm font-semibold text-ink">{{ d.description }} · {{ formatSignedCents(d.amount) }}</span>
            <span class="text-xs text-muted">{{ t('Confiança {0}%', [formatLocaleNumber(d.confidence * 100, 0)]) }}</span>
          </div>
          <ul class="mt-2 space-y-2">
            <li v-for="tx in d.transactions" :key="tx.id" class="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
              <span>
                {{ formatDatePt(tx.date) }} · {{ tx.description }}
                <template v-if="tx.account_name"> · {{ tx.account_name }}</template>
                <template v-if="tx.category_name"> · {{ tx.category_name }}</template>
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
          <span class="block text-sm font-semibold text-ink">{{ r.description }} · {{ formatSignedCents(r.amount) }}</span>
          <span class="block text-xs text-muted">
            {{ periodicityLabel(r.periodicity) }} · {{ r.count }} {{ t('movimentos') }} ·
            {{ r.is_subscription ? t('provável subscrição') : t('provável recorrente') }} ·
            {{ t('Confiança {0}%', [formatLocaleNumber(r.confidence * 100, 0)]) }} · {{ t('último') }} {{ formatDatePt(r.last_date) }}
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
              {{ formatDatePt(tx.date) }} · {{ tx.description }} · {{ formatSignedCents(tx.amount) }}
            </li>
          </ul>
        </li>
      </ul>
    </div>

    <div class="mt-6 border-t border-line pt-5">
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
              <span>{{ g.name }} × {{ g.people.length }} · {{ t('semelhança {0}%', [formatLocaleNumber((g.similarity || 1) * 100, 0)]) }}<template v-if="g.conflict"> · {{ t('conflito de tipos') }}</template></span>
              <button v-for="sourceId in g.source_ids" :key="sourceId" type="button" class="btn-secondary" :disabled="cleanupBusy || g.conflict" @click="mergePerson(g, sourceId)">
                {{ t('Fundir em {0}', [g.name]) }}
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
          <ul class="mt-1 space-y-1 text-sm text-muted">
            <li v-for="g in cleanup.similar_accounts.slice(0, 10)" :key="g.target_id">
              {{ g.items.map((i) => i.name).join(' ≈ ') }} · {{ t('semelhança {0}%', [formatLocaleNumber(g.similarity * 100, 0)]) }}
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
