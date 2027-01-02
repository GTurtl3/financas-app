<script setup>
// Imports
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { computed, onMounted, ref, watch } from 'vue';
import { createRequestSequencer } from '../utils/requestSequence.js';
import { useActionBusy } from '../composables/useActionBusy.js';
import { importService } from '../services/importService.js';
import { accountService } from '../services/accountService.js';
import { categoryService } from '../services/categoryService.js';
import { ruleService } from '../services/ruleService.js';
import StatementUploadCard from '../components/imports/StatementUploadCard.vue';
import QuarantineItemCard from '../components/imports/QuarantineItemCard.vue';
import { maskSensitiveText } from '../utils/formatters.js';
import { confirmDialog } from '../services/confirmDialog.js';

defineProps({ embedded: { type: Boolean, default: false } });

// Variables
const accounts = ref([]);
const categories = ref([]);
const quarantineItems = ref([]);
const selectedAccountFilter = ref('');
const uploading = ref(false);
const loadingQuarantine = ref(true);
const lastSummary = ref(null);
const errorMessage = ref('');
const ruleSuggestions = ref([]);
const selectedIds = ref([]);
const yearFilter = ref('');
const confidenceFilter = ref('');
const recommendationFilter = ref('');
const searchFilter = ref('');
const visibleLimit = ref(25);
const { isBusy, run: runBusy } = useActionBusy();
const lastBatchId = ref(null);
const feedbackMessage = ref('');

// Helper Methods
function notifySidebarUpdate() {
  window.dispatchEvent(new Event('quarantine-updated'));
}

const quarantineSeq = createRequestSequencer();
async function loadQuarantine() {
  const token = quarantineSeq.next();
  loadingQuarantine.value = true;
  errorMessage.value = '';
  try {
    const items = await importService.getQuarantine({
      accountId: selectedAccountFilter.value || undefined
    });
    if (!quarantineSeq.isCurrent(token)) return;
    quarantineItems.value = items;
    selectedIds.value = selectedIds.value.filter((id) => quarantineItems.value.some((item) => item.id === id));
  } catch (error) {
    if (quarantineSeq.isCurrent(token)) errorMessage.value = error.message;
  } finally {
    if (quarantineSeq.isCurrent(token)) loadingQuarantine.value = false;
  }
}

const years = computed(() => [...new Set(quarantineItems.value.map((i) => i.year).filter(Boolean))].sort((a, b) => b - a));
const filteredItems = computed(() => quarantineItems.value.filter((item) =>
  (!yearFilter.value || item.year === Number(yearFilter.value)) &&
  (!confidenceFilter.value || item.duplicate_confidence >= Number(confidenceFilter.value)) &&
  (!recommendationFilter.value || item.recommendation === recommendationFilter.value) &&
  (!searchFilter.value || item.description.toLowerCase().includes(searchFilter.value.toLowerCase()))));
// Grupos ordenados pelo total filtrado (não pela fatia visível).
const groupedItems = computed(() => {
  const totals = new Map();
  for (const item of filteredItems.value) totals.set(item.group_key, (totals.get(item.group_key) || 0) + 1);
  const groups = new Map();
  for (const item of filteredItems.value.slice(0, visibleLimit.value)) {
    const group = groups.get(item.group_key) || { key: item.group_key, label: item.group_label, items: [], total: totals.get(item.group_key) };
    group.items.push(item); groups.set(item.group_key, group);
  }
  return [...groups.values()].sort((a, b) => b.total - a.total);
});
// Mudar filtro: seleção invisível deixa de contar para bulk destrutivo e
// a paginação volta ao início.
watch([yearFilter, confidenceFilter, recommendationFilter, searchFilter, selectedAccountFilter], () => {
  visibleLimit.value = 25;
  const visibleIds = new Set(filteredItems.value.map((item) => item.id));
  selectedIds.value = selectedIds.value.filter((id) => visibleIds.has(id));
});
function toggleSelect(id) {
  selectedIds.value = selectedIds.value.includes(id)
    ? selectedIds.value.filter((x) => x !== id) : [...selectedIds.value, id];
}
function selectItems(items) { selectedIds.value = [...new Set([...selectedIds.value, ...items.map((i) => i.id)])]; }
const recommendedIgnoreIds = computed(() => filteredItems.value.filter((i) => i.recommendation === 'IGNORE').map((i) => i.id));
function selectRecommendedIgnore() { selectItems(filteredItems.value.filter((i) => i.recommendation === 'IGNORE')); }

// Main Logic
async function handleUpload(summary) {
  uploading.value = true;
  errorMessage.value = '';
  try {
    lastSummary.value = summary;
    await loadQuarantine();
    try {
      ruleSuggestions.value = await importService.getRuleSuggestions();
    } catch (error) {
      errorMessage.value = t('Não foi possível carregar sugestões de regras: {0}', [error.message]);
    }
    notifySidebarUpdate();
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    uploading.value = false;
  }
}

async function handleResolveItem({ id, action, category_id, type }) {
  errorMessage.value = '';
  await runBusy(`resolve:${id}`, async () => {
    try {
      await importService.resolveItem(id, { action, category_id, type });
      selectedIds.value = selectedIds.value.filter((x) => x !== id);
      await loadQuarantine();
      notifySidebarUpdate();
    } catch (error) {
      errorMessage.value = error.message;
    }
  });
}

async function handleBulkAction(action, ids = selectedIds.value) {
  if (!ids.length) return;
  const label = action === 'IGNORE' ? t('ignorar selecionados como duplicados') : t('importar selecionados');
  if (!await confirmDialog(t('Confirmas {0} ({1} itens)?', [label, ids.length]), { danger: action === 'IGNORE' })) return;
  errorMessage.value = '';
  await runBusy('quarantine-bulk', async () => {
    try {
      const result = await importService.bulkResolve(ids, action);
      lastBatchId.value = result.batch_id;
      feedbackMessage.value = t('Lote aplicado. Podes desfazer.');
      selectedIds.value = [];
      await loadQuarantine(); notifySidebarUpdate();
    } catch (error) { errorMessage.value = error.message; }
  });
}
async function undoLastBatch() {
  if (!lastBatchId.value) return;
  errorMessage.value = '';
  await runBusy('quarantine-undo', async () => {
    try {
      await importService.bulkUndo(lastBatchId.value);
      lastBatchId.value = null; feedbackMessage.value = t('Lote desfeito.');
      await loadQuarantine(); notifySidebarUpdate();
    } catch (error) { errorMessage.value = error.message; }
  });
}

async function acceptSuggestion(suggestion) {
  if (!suggestion.suggested_category_id) return;
  errorMessage.value = '';
  await runBusy(`suggestion:${suggestion.keyword}`, async () => {
  try {
    await ruleService.create({
      keyword: suggestion.keyword,
      category_id: suggestion.suggested_category_id,
      type: 'EXPENSE'
    });
    ruleSuggestions.value = ruleSuggestions.value.filter((s) => s.keyword !== suggestion.keyword);
  } catch (error) {
    errorMessage.value = error.message;
  }
  });
}

// Lifecycle
onMounted(async () => {
  // Independentes: falha/lentidão numa lista não esconde contas nem quarentena.
  const loads = [
    accountService.getAll().then((v) => { accounts.value = v; }),
    categoryService.getAll().then((v) => { categories.value = v; }),
    loadQuarantine()
  ];
  const results = await Promise.allSettled(loads);
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) errorMessage.value = failed.reason?.message || t('Erro ao carregar dados.');
  try {
    ruleSuggestions.value = await importService.getRuleSuggestions();
  } catch (error) {
    errorMessage.value = t('Não foi possível carregar sugestões de regras: {0}', [error.message]);
  }
});
</script>

<template>
  <div class="space-y-6">
    <div>
      <component :is="embedded ? 'h2' : 'h1'" class="text-2xl font-bold text-ink">{{ t('Importação & Quarentena') }}</component>
      <p class="text-sm text-muted">{{ t('Carrega extratos bancários e revê possíveis movimentos duplicados') }}</p>
    </div>

    <div v-if="errorMessage" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-sm text-negative" role="alert">
      {{ errorMessage }}
    </div>

    <StatementUploadCard
      :accounts="accounts"
      :uploading="uploading"
      :last-summary="lastSummary"
      @upload="handleUpload"
      @clear-summary="lastSummary = null"
    />

    <section v-if="ruleSuggestions.length" class="rounded-xl border border-line bg-surface p-4" aria-labelledby="sugestoes-regras">
      <h2 id="sugestoes-regras" class="text-lg font-semibold text-ink">{{ t('Sugestões de regras') }}</h2>
      <p class="text-sm text-muted">{{ t('Padrões repetidos sem categoria. Nada é aplicado sem confirmares.') }}</p>
      <ul class="mt-3 space-y-2">
        <li v-for="suggestion in ruleSuggestions" :key="suggestion.keyword" class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3">
          <span class="text-sm text-ink">
            <strong>{{ suggestion.keyword }}</strong> — {{ t('{0} movimentos', [suggestion.count]) }}
            <span v-if="suggestion.suggested_category_name" class="text-muted">{{ t('· categoria sugerida:') }} {{ maskSensitiveText(suggestion.suggested_category_name) }}</span>
          </span>
          <button
            v-if="suggestion.suggested_category_id"
            type="button"
            :disabled="isBusy(`suggestion:${suggestion.keyword}`)" class="min-h-11 rounded-lg bg-inkbtn px-3 py-1.5 text-xs font-medium text-inkbtn-ink hover:bg-inkbtn-hover" :aria-label="t('Criar regra para {0}', [suggestion.keyword])"
            @click="acceptSuggestion(suggestion)"
          >
{{ t('Criar regra') }} </button>
        </li>
      </ul>
    </section>

    <div class="space-y-4">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div class="flex items-center gap-3">
          <h2 class="text-lg font-semibold text-ink">
{{ t('Quarentena (') }}{{ loadingQuarantine && quarantineItems.length === 0 ? '…' : quarantineItems.length }})
          </h2>

          <select
            v-model="selectedAccountFilter"
            class="min-h-11 w-full max-w-xs rounded-lg border border-line-strong bg-surface px-2.5 text-sm" :aria-label="t('Filtrar por conta')"
            @change="loadQuarantine"
          >
            <option value="">{{ t('Todas as contas') }}</option>
            <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
          </select>
        </div>

        <div v-if="quarantineItems.length > 0" class="flex flex-wrap items-center gap-2">
          <button v-if="recommendedIgnoreIds.length" type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium" :disabled="isBusy('quarantine-bulk')" @click="handleBulkAction('IGNORE', recommendedIgnoreIds)">{{ t('Ignorar recomendados ({0})', [recommendedIgnoreIds.length]) }}</button>
          <button type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium" @click="selectItems(filteredItems)">{{ t('Selecionar todos os filtrados ({0})', [filteredItems.length]) }}</button>
          <template v-if="selectedIds.length">
          <button type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium" @click="selectedIds = []">{{ t('Limpar seleção') }} ({{ selectedIds.length }})</button>
          <button type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium" :disabled="isBusy('quarantine-bulk')" @click="handleBulkAction('IGNORE')">{{ t('Ignorar selecionados ({0})', [selectedIds.length]) }}</button>
          <button type="button" class="min-h-11 rounded-lg bg-inkbtn px-3 text-xs font-medium text-inkbtn-ink" :disabled="isBusy('quarantine-bulk')" @click="handleBulkAction('IMPORT')">{{ t('Importar selecionados ({0})', [selectedIds.length]) }}</button>
          </template>
          <button v-if="lastBatchId" type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium" :disabled="isBusy('quarantine-undo')" @click="undoLastBatch">{{ isBusy('quarantine-undo') ? t('A desfazer…') : t('Desfazer lote') }}</button>
        </div>
      </div>

      <p v-if="feedbackMessage" class="text-sm text-positive-strong" role="status">{{ feedbackMessage }}</p>
      <div class="grid grid-cols-2 lg:grid-cols-5 gap-2" :aria-label="t('Filtros da quarentena')">
        <select v-model="yearFilter" class="min-h-11 rounded-lg border border-line-strong bg-surface px-2 text-sm" :aria-label="t('Filtrar por ano')"><option value="">{{ t('Todos os anos') }}</option><option v-for="year in years" :key="year" :value="year">{{ year }} ({{ quarantineItems.filter((i) => i.year === year).length }})</option></select>
        <select v-model="confidenceFilter" class="min-h-11 rounded-lg border border-line-strong bg-surface px-2 text-sm" :aria-label="t('Confiança mínima')"><option value="">{{ t('Qualquer confiança') }}</option><option value="85">≥85%</option><option value="95">≥95%</option><option value="100">100%</option></select>
        <select v-model="recommendationFilter" class="min-h-11 rounded-lg border border-line-strong bg-surface px-2 text-sm" :aria-label="t('Recomendação')"><option value="">{{ t('Todas as recomendações') }}</option><option value="IGNORE">{{ t('Recomendado ignorar') }}</option><option value="REVIEW">{{ t('Rever manualmente') }}</option></select>
        <input v-model="searchFilter" type="search" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-sm lg:col-span-2" :placeholder="t('Pesquisar na quarentena')" :aria-label="t('Pesquisar na quarentena')" />
      </div>
      <p v-if="!loadingQuarantine || quarantineItems.length" class="text-xs text-muted" role="status">{{ filteredItems.length }} / {{ quarantineItems.length }} {{ t('movimentos') }}</p>
      <div v-if="loadingQuarantine" class="text-sm text-muted">{{ t('A carregar quarentena...') }}</div>

      <div
        v-else-if="filteredItems.length === 0"
        class="bg-surface rounded-xl border border-line p-8 text-center text-sm text-muted"
      >
{{ t('Sem movimentos pendentes em quarentena. Tudo limpo!') }} </div>

      <div v-else class="space-y-4">
        <section v-for="group in groupedItems" :key="group.key" class="space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-semibold text-ink">{{ group.label }} · {{ t('{0} de {1}', [group.items.length, group.total]) }}</h3>
            <button type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-xs" @click="selectItems(group.items)">{{ t('Selecionar grupo') }}</button>
          </div>
          <QuarantineItemCard v-for="item in group.items" :key="item.id" :item="item" :categories="categories"
            :selected="selectedIds.includes(item.id)" :busy="isBusy(`resolve:${item.id}`)" @resolve="handleResolveItem" @toggle-select="toggleSelect" />
        </section>
        <button v-if="visibleLimit < filteredItems.length" type="button" class="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm" @click="visibleLimit += 25">
          {{ t('Mostrar mais') }} ({{ Math.min(visibleLimit, filteredItems.length) }}/{{ filteredItems.length }})
        </button>
      </div>
    </div>
  </div>
</template>