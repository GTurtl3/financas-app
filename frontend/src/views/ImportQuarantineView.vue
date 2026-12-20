<script setup>
// Imports
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { computed, onMounted, ref } from 'vue';
import { importService } from '../services/importService.js';
import { accountService } from '../services/accountService.js';
import { categoryService } from '../services/categoryService.js';
import { ruleService } from '../services/ruleService.js';
import StatementUploadCard from '../components/imports/StatementUploadCard.vue';
import QuarantineItemCard from '../components/imports/QuarantineItemCard.vue';

// Variables
const accounts = ref([]);
const categories = ref([]);
const quarantineItems = ref([]);
const selectedAccountFilter = ref('');
const uploading = ref(false);
const loadingQuarantine = ref(false);
const lastSummary = ref(null);
const errorMessage = ref('');
const ruleSuggestions = ref([]);
const selectedIds = ref([]);
const yearFilter = ref('');
const confidenceFilter = ref('');
const recommendationFilter = ref('');
const searchFilter = ref('');
const visibleLimit = ref(100);
const lastBatchId = ref(null);
const feedbackMessage = ref('');

// Helper Methods
function notifySidebarUpdate() {
  window.dispatchEvent(new Event('quarantine-updated'));
}

async function loadQuarantine() {
  loadingQuarantine.value = true;
  try {
    quarantineItems.value = await importService.getQuarantine({
      accountId: selectedAccountFilter.value || undefined
    });
    selectedIds.value = selectedIds.value.filter((id) => quarantineItems.value.some((item) => item.id === id));
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    loadingQuarantine.value = false;
  }
}

const years = computed(() => [...new Set(quarantineItems.value.map((i) => i.year).filter(Boolean))].sort((a, b) => b - a));
const filteredItems = computed(() => quarantineItems.value.filter((item) =>
  (!yearFilter.value || item.year === Number(yearFilter.value)) &&
  (!confidenceFilter.value || item.duplicate_confidence >= Number(confidenceFilter.value)) &&
  (!recommendationFilter.value || item.recommendation === recommendationFilter.value) &&
  (!searchFilter.value || item.description.toLowerCase().includes(searchFilter.value.toLowerCase()))));
const groupedItems = computed(() => {
  const groups = new Map();
  for (const item of filteredItems.value.slice(0, visibleLimit.value)) {
    const group = groups.get(item.group_key) || { key: item.group_key, label: item.group_label, items: [] };
    group.items.push(item); groups.set(item.group_key, group);
  }
  return [...groups.values()].sort((a, b) => b.items.length - a.items.length);
});
function toggleSelect(id) {
  selectedIds.value = selectedIds.value.includes(id)
    ? selectedIds.value.filter((x) => x !== id) : [...selectedIds.value, id];
}
function selectItems(items) { selectedIds.value = [...new Set([...selectedIds.value, ...items.map((i) => i.id)])]; }
function selectRecommendedIgnore() { selectItems(filteredItems.value.filter((i) => i.recommendation === 'IGNORE')); }

// Main Logic
async function handleUpload(summary) {
  uploading.value = true;
  errorMessage.value = '';
  try {
    lastSummary.value = summary;
    await loadQuarantine();
    ruleSuggestions.value = await importService.getRuleSuggestions().catch(() => []);
    notifySidebarUpdate();
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    uploading.value = false;
  }
}

async function handleResolveItem({ id, action, category_id, type }) {
  errorMessage.value = '';
  try {
    await importService.resolveItem(id, { action, category_id, type });
    await loadQuarantine();
    notifySidebarUpdate();
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function handleBulkAction(action, ids = selectedIds.value) {
  if (!ids.length) return;
  const label = action === 'IGNORE' ? t('ignorar selecionados como duplicados') : t('importar selecionados');
  if (!window.confirm(t('Confirmas {0} ({1} itens)?', [label, ids.length]))) return;
  try {
    const result = await importService.bulkResolve(ids, action);
    lastBatchId.value = result.batch_id;
    feedbackMessage.value = t('Lote aplicado. Podes desfazer.');
    selectedIds.value = [];
    await loadQuarantine(); notifySidebarUpdate();
  } catch (error) { errorMessage.value = error.message; }
}
async function undoLastBatch() {
  try {
    await importService.bulkUndo(lastBatchId.value);
    lastBatchId.value = null; feedbackMessage.value = t('Lote desfeito.');
    await loadQuarantine(); notifySidebarUpdate();
  } catch (error) { errorMessage.value = error.message; }
}

async function acceptSuggestion(suggestion) {
  if (!suggestion.suggested_category_id) return;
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
  ruleSuggestions.value = await importService.getRuleSuggestions().catch(() => []);
});
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-bold text-ink">{{ t('Importação & Quarentena') }}</h1>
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
            <span v-if="suggestion.suggested_category_name" class="text-muted">{{ t('· categoria sugerida:') }} {{ suggestion.suggested_category_name }}</span>
          </span>
          <button
            v-if="suggestion.suggested_category_id"
            type="button"
            class="min-h-10 rounded-lg bg-inkbtn px-3 py-1.5 text-xs font-medium text-inkbtn-ink hover:bg-inkbtn-hover"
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
{{ t('Quarentena (') }}{{ quarantineItems.length }})
          </h2>

          <select
            v-model="selectedAccountFilter"
            class="rounded-lg border border-line-strong bg-surface px-2.5 py-1 text-xs"
            @change="loadQuarantine"
          >
            <option value="">{{ t('Todas as contas') }}</option>
            <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
          </select>
        </div>

        <div v-if="quarantineItems.length > 0" class="flex flex-wrap items-center gap-2">
          <button type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium" @click="selectRecommendedIgnore">{{ t('Selecionar recomendados ignorar') }}</button>
          <button type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium" @click="selectItems(filteredItems)">{{ t('Selecionar filtrados') }}</button>
          <button type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium" :disabled="!selectedIds.length" @click="selectedIds = []">{{ t('Limpar seleção') }} ({{ selectedIds.length }})</button>
          <button type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium" :disabled="!selectedIds.length" @click="handleBulkAction('IGNORE')">{{ t('Ignorar selecionados') }}</button>
          <button type="button" class="min-h-11 rounded-lg bg-inkbtn px-3 text-xs font-medium text-inkbtn-ink" :disabled="!selectedIds.length" @click="handleBulkAction('IMPORT')">{{ t('Importar selecionados') }}</button>
          <button v-if="lastBatchId" type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium" @click="undoLastBatch">{{ t('Desfazer lote') }}</button>
        </div>
      </div>

      <p v-if="feedbackMessage" class="text-sm text-positive-strong" role="status">{{ feedbackMessage }}</p>
      <div class="grid grid-cols-2 lg:grid-cols-5 gap-2" :aria-label="t('Filtros da quarentena')">
        <select v-model="yearFilter" class="min-h-11 rounded-lg border border-line-strong bg-surface px-2 text-sm" :aria-label="t('Filtrar por ano')"><option value="">{{ t('Todos os anos') }}</option><option v-for="year in years" :key="year" :value="year">{{ year }} ({{ quarantineItems.filter((i) => i.year === year).length }})</option></select>
        <select v-model="confidenceFilter" class="min-h-11 rounded-lg border border-line-strong bg-surface px-2 text-sm" :aria-label="t('Confiança mínima')"><option value="">{{ t('Qualquer confiança') }}</option><option value="85">≥85%</option><option value="95">≥95%</option><option value="100">100%</option></select>
        <select v-model="recommendationFilter" class="min-h-11 rounded-lg border border-line-strong bg-surface px-2 text-sm" :aria-label="t('Recomendação')"><option value="">{{ t('Todas as recomendações') }}</option><option value="IGNORE">{{ t('Recomendado ignorar') }}</option><option value="REVIEW">{{ t('Rever manualmente') }}</option></select>
        <input v-model="searchFilter" type="search" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-sm lg:col-span-2" :placeholder="t('Pesquisar na quarentena')" :aria-label="t('Pesquisar na quarentena')" />
      </div>
      <p class="text-xs text-muted" role="status">{{ filteredItems.length }} / {{ quarantineItems.length }} {{ t('movimentos') }}</p>
      <div v-if="loadingQuarantine" class="text-sm text-muted">{{ t('A carregar quarentena...') }}</div>

      <div
        v-else-if="filteredItems.length === 0"
        class="bg-surface rounded-xl border border-line p-8 text-center text-sm text-muted"
      >
{{ t('Sem movimentos pendentes em quarentena. Tudo limpo!') }} </div>

      <div v-else class="space-y-4">
        <section v-for="group in groupedItems" :key="group.key" class="space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-semibold text-ink">{{ group.label }} · {{ group.items.length }}</h3>
            <button type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-xs" @click="selectItems(group.items)">{{ t('Selecionar grupo') }}</button>
          </div>
          <QuarantineItemCard v-for="item in group.items" :key="item.id" :item="item" :categories="categories"
            :selected="selectedIds.includes(item.id)" @resolve="handleResolveItem" @toggle-select="toggleSelect" />
        </section>
        <button v-if="visibleLimit < filteredItems.length" type="button" class="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm" @click="visibleLimit += 100">
          {{ t('Mostrar mais') }} ({{ Math.min(visibleLimit, filteredItems.length) }}/{{ filteredItems.length }})
        </button>
      </div>
    </div>
  </div>
</template>