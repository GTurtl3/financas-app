<script setup>
// Imports
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import {
  Plus,
  ArrowLeftRight,
  Pencil,
  Users,
  Trash2,
  Link2,
  Wand2,
  Layers,
  Sparkles
} from 'lucide-vue-next';
import { transactionService } from '../services/transactionService.js';
import { accountService } from '../services/accountService.js';
import { categoryService } from '../services/categoryService.js';
import { personService } from '../services/personService.js';
import { debtService } from '../services/debtService.js';
import { ruleService } from '../services/ruleService.js';
import { automationService } from '../services/automationService.js';
import { tagService } from '../services/tagService.js';
import { formatCents, formatSignedCents, formatDatePt, getTransactionTypeMeta } from '../utils/formatters.js';
import TransactionFiltersBar from '../components/transactions/TransactionFiltersBar.vue';
import TransactionBulkBar from '../components/transactions/TransactionBulkBar.vue';
import RuleSuggestionBanner from '../components/transactions/RuleSuggestionBanner.vue';
import TransactionFormModal from '../components/transactions/TransactionFormModal.vue';
import TransactionMobileCard from '../components/transactions/TransactionMobileCard.vue';
import InternalTransferModal from '../components/transactions/InternalTransferModal.vue';
import SplitTransactionModal from '../components/transactions/SplitTransactionModal.vue';
import LinkTransactionsModal from '../components/transactions/LinkTransactionsModal.vue';
import UncategorizedGroupsModal from '../components/transactions/UncategorizedGroupsModal.vue';
import PageHeader from '../components/layout/PageHeader.vue';
import SortableTh from '../components/SortableTh.vue';
import { useSortable } from '../composables/useSortable.js';
import ErrorSummary from '../components/layout/ErrorSummary.vue';
import { useModalSubmission } from '../composables/useModalSubmission.js';

// Variables
const route = useRoute();
const transactions = ref([]);
const totalCount = ref(0);
const filteredSummary = ref({ income: 0, expense: 0, net: 0 });
const accounts = ref([]);
const categories = ref([]);
const people = ref([]);
const tags = ref([]);
const loading = ref(false);
const feedbackMessage = ref('');
const errorMessage = ref('');

const pagination = reactive({ limit: 40, offset: 0 });
const { sortKey: sortBy, sortDir, toggleSort, setSort } = useSortable({
  key: 'transactions',
  columns: {
    date: { defaultDir: 'desc' }, description: {}, account: {},
    category: {}, type: {}, amount: { defaultDir: 'desc' }
  },
  defaultSort: { key: 'date', dir: 'desc' },
  onChange: () => { pagination.offset = 0; loadTransactions(true); }
});

const filters = reactive({
  search: '',
  accountId: '',
  categoryId: '',
  type: '',
  personId: '',
  tagId: '',
  startDate: '',
  endDate: '',
  uncategorized: route.query.uncategorized === 'true',
  year: ''
});

const selectedIds = ref([]);
const allFilteredSelected = ref(false);
const excludedIds = ref([]);
const lastBulkBatchId = ref(null);
const ruleSuggestion = ref(null);
const savingRule = ref(false);
const autoLinking = ref(false);
const autoOrganizing = ref(false);

const showTxModal = ref(false);
const editingTx = ref(null);
const showTransferModal = ref(false);
const showSplitModal = ref(false);
const splittingTx = ref(null);
const showLinkModal = ref(false);
const linkingTx = ref(null);
const showGroupsModal = ref(false);

// Submissão dos modais: busy bloqueia duplo-submit e o erro fica no modal.
const { busy: txBusy, error: txSubmitError, run: runTxSave, reset: resetTxSave } = useModalSubmission();
const { busy: transferBusy, error: transferSubmitError, run: runTransferSave, reset: resetTransferSave } = useModalSubmission();
const { busy: splitBusy, error: splitSubmitError, run: runSplitSave, reset: resetSplitSave } = useModalSubmission();
const { busy: linkBusy, error: linkSubmitError, run: runLinkSave, reset: resetLinkSave } = useModalSubmission();

const selectedCount = computed(() => allFilteredSelected.value
  ? Math.max(totalCount.value - excludedIds.value.length, 0)
  : selectedIds.value.length);
const isSelected = (id) => allFilteredSelected.value ? !excludedIds.value.includes(id) : selectedIds.value.includes(id);
const allOnPageSelected = computed(() =>
  transactions.value.length > 0 && transactions.value.every((t) => isSelected(t.id))
);

// Helper Methods
function buildApiFilters() {
  const { year, ...rest } = filters;
  return {
    ...rest,
    startDate: year ? `${year}-01-01` : filters.startDate,
    endDate: year ? `${year}-12-31` : filters.endDate,
    uncategorized: filters.uncategorized ? 'true' : undefined,
    sortBy: sortBy.value,
    sortDir: sortDir.value,
    limit: pagination.limit,
    offset: pagination.offset
  };
}

function showTemporaryFeedback(message) {
  feedbackMessage.value = message;
  setTimeout(() => { feedbackMessage.value = ''; }, 6000);
}

function extractSuggestedKeyword(description) {
  const cleaned = String(description || '')
    .replace(/^compra\s*\*\d+\s*/i, '')
    .replace(/^pagamento\s+/i, '')
    .replace(/^trf\.\s*mb\s*way\s*(para|de)\s*/i, '')
    .replace(/^transfer[eê]ncia\s*(para|de)\s*/i, '')
    .replace(/[.*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = cleaned.split(' ').filter((w) => w.length > 0);
  if (words.length === 0) return '';
  if (words[0].length >= 4 || words.length === 1) return words[0].toUpperCase();
  return `${words[0]} ${words[1]}`.toUpperCase();
}

function clearSelection() {
  selectedIds.value = [];
  excludedIds.value = [];
  allFilteredSelected.value = false;
}
function toggleSelectAll() {
  const pageIds = transactions.value.map((t) => t.id);
  if (allFilteredSelected.value) {
    excludedIds.value = allOnPageSelected.value
      ? [...new Set([...excludedIds.value, ...pageIds])]
      : excludedIds.value.filter((id) => !pageIds.includes(id));
  } else if (allOnPageSelected.value) {
    selectedIds.value = selectedIds.value.filter((id) => !pageIds.includes(id));
  } else {
    selectedIds.value = [...new Set([...selectedIds.value, ...pageIds])];
  }
}
function selectAllFiltered() {
  allFilteredSelected.value = true;
  excludedIds.value = [];
  selectedIds.value = [];
}

function toggleRowSelection(txId) {
  if (allFilteredSelected.value) {
    excludedIds.value = excludedIds.value.includes(txId)
      ? excludedIds.value.filter((id) => id !== txId)
      : [...excludedIds.value, txId];
    return;
  }
  if (selectedIds.value.includes(txId)) {
    selectedIds.value = selectedIds.value.filter((id) => id !== txId);
  } else {
    selectedIds.value = [...selectedIds.value, txId];
  }
}

async function loadReferenceData() {
  const loads = [
    accountService.getAll().then((v) => { accounts.value = v; }),
    categoryService.getAll().then((v) => { categories.value = v; }),
    personService.getAll().then((v) => { people.value = v; }),
    tagService.getAll().then((v) => { tags.value = v; })
  ];
  const results = await Promise.allSettled(loads);
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) errorMessage.value = failed.reason?.message || t('Erro ao carregar dados.');
}

async function loadTransactions(clear = false) {
  loading.value = true;
  errorMessage.value = '';
  if (clear) clearSelection();
  try {
    const res = await transactionService.getAll(buildApiFilters());
    transactions.value = res.items;
    totalCount.value = res.total;
    filteredSummary.value = res.summary || { income: 0, expense: 0, net: 0 };
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    loading.value = false;
  }
}

function applyFilters() {
  pagination.offset = 0;
  loadTransactions(true);
}

function resetFilters() {
  filters.search = '';
  filters.accountId = '';
  filters.categoryId = '';
  filters.type = '';
  filters.personId = '';
  filters.tagId = '';
  filters.startDate = '';
  filters.endDate = '';
  filters.uncategorized = false;
  filters.year = '';
  applyFilters();
}

function nextPage() {
  if (pagination.offset + pagination.limit < totalCount.value) {
    pagination.offset += pagination.limit;
    loadTransactions();
  }
}

function prevPage() {
  if (pagination.offset > 0) {
    pagination.offset = Math.max(0, pagination.offset - pagination.limit);
    loadTransactions();
  }
}

// Main Logic
function openCreateModal() {
  editingTx.value = null;
  showTxModal.value = true;
}

function openEditModal(tx) {
  editingTx.value = tx;
  showTxModal.value = true;
}

function openSplitModal(tx) {
  splittingTx.value = tx;
  showSplitModal.value = true;
}

function openLinkModal(tx) {
  linkingTx.value = tx;
  showLinkModal.value = true;
}

async function handleSaveTransaction({ id, payload }) {
  await runTxSave(async () => {
    if (id) {
      await transactionService.update(id, payload);
    } else {
      await transactionService.create(payload);
    }
    showTxModal.value = false;
    await loadTransactions();
  });
}

async function handleSaveTransfer(payload) {
  await runTransferSave(async () => {
    await transactionService.createTransfer(payload);
    showTransferModal.value = false;
    await loadTransactions();
  });
}

async function handleSaveSplit(payload) {
  const saved = await runSplitSave(async () => {
    await debtService.splitTransaction(payload);
    showSplitModal.value = false;
  });
  if (saved) showTemporaryFeedback(t('Divisão registada nas dívidas da(s) pessoa(s).'));
}

async function handleSaveLink(payload) {
  const saved = await runLinkSave(async () => {
    await transactionService.linkPair(payload);
    showLinkModal.value = false;
    await loadTransactions();
  });
  if (saved) showTemporaryFeedback(t('Movimentos ligados com sucesso.'));
}

async function handleQuickCategoryChange(tx, event) {
  const newCategoryId = event.target.value ? Number(event.target.value) : null;
  try {
    await transactionService.update(tx.id, { category_id: newCategoryId });
    await loadTransactions();

    if (newCategoryId) {
      const cat = categories.value.find((c) => c.id === newCategoryId);
      const keyword = extractSuggestedKeyword(tx.description);
      if (cat && keyword) {
        ruleSuggestion.value = {
          keyword,
          categoryId: newCategoryId,
          categoryName: cat.name
        };
      }
    } else {
      ruleSuggestion.value = null;
    }
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function handleSaveQuickRule({ keyword, categoryId, categoryName }) {
  savingRule.value = true;
  errorMessage.value = '';
  try {
    await ruleService.create({ keyword, match_type: 'CONTAINS', category_id: categoryId });
    const summary = await ruleService.applyRetroactively();
    ruleSuggestion.value = null;
    await loadTransactions();
    showTemporaryFeedback(t('Regra "{0}" → "{1}" guardada! Atualizados {2} movimento(s) semelhantes.', [keyword, categoryName, summary.updated]));
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    savingRule.value = false;
  }
}

function bulkPayload(extra) {
  if (!allFilteredSelected.value) return { ids: selectedIds.value, ...extra };
  const { limit, offset, sortBy: _s, sortDir: _d, ...filtersOnly } = buildApiFilters();
  return { all_filtered: true, filters: filtersOnly, excluded_ids: excludedIds.value, expected_count: selectedCount.value, ...extra };
}
function confirmBulk() {
  return !allFilteredSelected.value || window.confirm(t('Aplicar a {0} movimento(s) selecionado(s)?', [selectedCount.value]));
}
async function undoBulk() {
  if (!lastBulkBatchId.value) return;
  try {
    await transactionService.bulkUndo(lastBulkBatchId.value);
    lastBulkBatchId.value = null;
    clearSelection();
    await loadTransactions();
    showTemporaryFeedback(t('Lote desfeito.'));
  } catch (error) { errorMessage.value = error.message; }
}
async function handleBulkCategory(categoryId) {
  if (!confirmBulk()) return;
  errorMessage.value = '';
  try {
    const res = await transactionService.bulkUpdate(bulkPayload({ category_id: categoryId }));
    lastBulkBatchId.value = res.batch_id;
    clearSelection();
    await loadTransactions();
    showTemporaryFeedback(t('Categoria atualizada em {0} movimento(s).', [res.updatedCount]));
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function handleBulkType(type) {
  if (!confirmBulk()) return;
  errorMessage.value = '';
  try {
    const res = await transactionService.bulkUpdate(bulkPayload({ type }));
    lastBulkBatchId.value = res.batch_id;
    clearSelection();
    await loadTransactions();
    showTemporaryFeedback(t('Tipo atualizado em {0} movimento(s).', [res.updatedCount]));
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function handleBulkTag(tagId) {
  if (!confirmBulk()) return;
  errorMessage.value = '';
  try {
    const res = await transactionService.bulkUpdate(bulkPayload({ add_tag_ids: [tagId] }));
    lastBulkBatchId.value = res.batch_id;
    clearSelection();
    await loadTransactions();
    showTemporaryFeedback(t('Tag adicionada a {0} movimento(s).', [res.updatedCount]));
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function handleBulkDelete() {
  if (!window.confirm(t('Eliminar {0} movimento(s) selecionado(s)? Podes desfazer depois.', [selectedCount.value]))) return;
  errorMessage.value = '';
  try {
    const res = await transactionService.bulkDelete(bulkPayload({}));
    lastBulkBatchId.value = res.batch_id;
    clearSelection();
    await loadTransactions();
    showTemporaryFeedback(t('{0} movimento(s) eliminado(s).', [res.deletedCount]));
  } catch (error) { errorMessage.value = error.message; }
}

async function handleAutoLinkTransfers() {
  autoLinking.value = true;
  errorMessage.value = '';
  try {
    const res = await transactionService.autoLinkTransfers();
    await loadTransactions();
    if (res.linkedPairsCount > 0) {
      showTemporaryFeedback(t('Foram emparelhados {0} par(es) de transferências internas.', [res.linkedPairsCount]));
    } else {
      showTemporaryFeedback(t('Nenhum novo par de transferências internas encontrado.'));
    }
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    autoLinking.value = false;
  }
}

async function handleAutoOrganizeAll() {
  autoOrganizing.value = true;
  errorMessage.value = '';
  try {
    const res = await automationService.autoOrganize();
    await Promise.all([loadReferenceData(), loadTransactions()]);
    const totalCat = res.rulesApplied + res.autoCategorized;
    showTemporaryFeedback(
      `Auto-organização concluída: ${totalCat} movimento(s) categorizados (${res.rulesApplied} por regras, ${res.autoCategorized} 
      entidades conhecidas), ${res.profilesCreated} perfil(is) criados, ${res.transactionsLinkedToProfiles} 
      movimento(s) associados a perfis e ${res.transfersLinked} transferência(s) ligadas.`
    );
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    autoOrganizing.value = false;
  }
}

async function handleDeleteTransaction(tx) {
  if (!window.confirm(t('Eliminar "{0}" ({1})?', [tx.description, formatCents(tx.amount)]))) return;
  try {
    await transactionService.remove(tx.id);
    selectedIds.value = selectedIds.value.filter((id) => id !== tx.id);
    excludedIds.value = excludedIds.value.filter((id) => id !== tx.id);
    await loadTransactions();
  } catch (error) {
    errorMessage.value = error.message;
  }
}

// Lifecycle
function onEscapeClear(event) {
  if (event.key !== 'Escape' || selectedCount.value === 0) return;
  if (event.target instanceof HTMLElement && event.target.matches('input, textarea, select')) return;
  clearSelection();
  showTemporaryFeedback(t('Seleção limpa.'));
}
onMounted(async () => {
  window.addEventListener('keydown', onEscapeClear);
  await Promise.allSettled([loadReferenceData(), loadTransactions()]);
});
onUnmounted(() => window.removeEventListener('keydown', onEscapeClear));
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold text-ink">{{ t('Movimentos') }}</h1>
        <p class="text-sm text-muted">{{ t('Consulta, categoriza e divide despesas ou transferências') }}</p>
        <details class="mt-2 max-w-2xl rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink-2">
          <summary class="min-h-11 cursor-pointer py-2 font-semibold text-ink">{{ t('Como organizar estes movimentos?') }}</summary>
          <ol class="list-decimal space-y-1 pb-2 pl-5">
            <li>{{ t('Filtra, por exemplo, só sem categoria.') }}</li>
            <li>{{ t('Seleciona a página ou todos os filtrados.') }}</li>
            <li>{{ t('Na barra de lote, escolhe categoria, tipo ou tag e aplica.') }}</li>
          </ol>
        </details>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <details class="relative">
          <summary class="flex min-h-11 cursor-pointer list-none items-center rounded-lg border border-line-strong bg-surface px-3.5 py-2 text-sm font-medium text-ink">{{ t('Organizar') }}</summary>
          <div class="absolute right-0 z-20 mt-2 flex w-64 flex-col gap-2 rounded-xl border border-line bg-surface p-2 shadow-lg">
        <button
          type="button"
          :disabled="autoOrganizing"
          class="inline-flex items-center gap-1.5 rounded-lg bg-inkbtn px-3.5 py-2 text-sm font-medium text-inkbtn-ink hover:bg-inkbtn-hover"
          @click="handleAutoOrganizeAll"
        >
          <Sparkles class="w-4 h-4 text-primary-bright" />
          {{ autoOrganizing ? t('A organizar...') : t('Auto-Organizar Tudo') }}
        </button>

        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-warning-line bg-warning-soft px-3.5 py-2 text-sm font-medium text-warning-ink hover:bg-warning-soft"
          @click="showGroupsModal = true"
        >
          <Layers class="w-4 h-4" />
{{ t('Categorizar por Grupos') }} </button>

        <button
          type="button"
          :disabled="autoLinking"
          class="inline-flex items-center gap-1.5 rounded-lg border border-accent-line bg-accent-soft px-3.5 py-2 text-sm font-medium text-accent hover:bg-accent-soft"
          @click="handleAutoLinkTransfers"
        >
          <Wand2 class="w-4 h-4" />
          {{ autoLinking ? t('A procurar pares...') : t('Auto-ligar Transferências') }}
        </button>

        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3.5 py-2 text-sm font-medium text-ink-2 hover:bg-surface-2"
          @click="showTransferModal = true"
        >
          <ArrowLeftRight class="w-4 h-4" />
{{ t('Transferência Interna') }} </button>

          </div>
        </details>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover"
          @click="openCreateModal"
        >
          <Plus class="w-4 h-4" />
{{ t('Novo Movimento') }} </button>
      </div>
    </div>

    <TransactionFiltersBar
      :filters="filters"
      :accounts="accounts"
      :categories="categories"
      :people="people"
      :tags="tags"
      @apply="applyFilters"
      @reset="resetFilters"
    />
    <section class="grid grid-cols-3 gap-2 rounded-xl border border-line bg-surface px-4 py-3 text-center sm:text-left" :aria-label="t('Totais dos movimentos filtrados')">
      <div><p class="text-xs text-muted">{{ t('Receitas') }}</p><p class="font-bold tabular-nums text-positive">{{ formatCents(filteredSummary.income) }}</p></div>
      <div><p class="text-xs text-muted">{{ t('Despesas') }}</p><p class="font-bold tabular-nums text-negative">{{ formatCents(filteredSummary.expense) }}</p></div>
      <div><p class="text-xs text-muted">{{ t('Balanço Líquido') }}</p><p class="font-bold tabular-nums" :class="filteredSummary.net >= 0 ? 'text-positive' : 'text-negative'">{{ formatCents(filteredSummary.net) }}</p></div>
    </section>
    <div class="flex flex-wrap items-center gap-2 text-sm">
      <label>{{ t('Por página') }}
        <select v-model.number="pagination.limit" class="min-h-11 rounded-lg border border-line-strong bg-surface px-2" @change="applyFilters">
          <option :value="40">40</option><option :value="100">100</option><option :value="200">200</option>
        </select>
      </label>
      <div class="inline-flex rounded-lg border border-line-strong bg-surface p-1" role="group" :aria-label="t('Ordenar por data')">
        <button type="button" :aria-pressed="sortBy==='date' && sortDir==='desc'" :class="['min-h-11 rounded-md px-3', sortBy==='date' && sortDir==='desc' ? 'bg-primary font-semibold text-primary-ink' : 'text-ink']" @click="setSort('date', 'desc'); applyFilters()">{{ t('Mais recentes primeiro') }}</button>
        <button type="button" :aria-pressed="sortBy==='date' && sortDir==='asc'" :class="['min-h-11 rounded-md px-3', sortBy==='date' && sortDir==='asc' ? 'bg-primary font-semibold text-primary-ink' : 'text-ink']" @click="setSort('date', 'asc'); applyFilters()">{{ t('Mais antigos primeiro') }}</button>
      </div>
      <span role="status">{{ totalCount }} {{ t('movimentos no total') }}</span>
      <button v-if="totalCount > transactions.length && !allFilteredSelected" type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 font-medium text-ink" @click="selectAllFiltered">{{ t('Selecionar todos os {0} filtrados', [totalCount]) }}</button>
    </div>

    <RuleSuggestionBanner
      :suggestion="ruleSuggestion"
      :saving="savingRule"
      @save="handleSaveQuickRule"
      @dismiss="ruleSuggestion = null"
    />

    <TransactionBulkBar
      :selected-count="selectedCount"
      :categories="categories"
      :tags="tags"
      @apply-category="handleBulkCategory"
      @apply-type="handleBulkType"
      @apply-tag="handleBulkTag"
      @delete-selected="handleBulkDelete"
      @clear="clearSelection"
    />

    <div v-if="feedbackMessage || lastBulkBatchId" class="flex flex-wrap items-center gap-3 rounded-lg bg-positive-soft border border-positive-line p-3 text-sm text-positive-strong" role="status">
      <span>{{ feedbackMessage }}</span>
      <button v-if="lastBulkBatchId" type="button" class="min-h-11 rounded-lg border border-positive-line bg-surface px-3 font-medium text-ink" @click="undoBulk">{{ t('Desfazer lote') }}</button>
    </div>

    <ErrorSummary :message="errorMessage" />

    <!-- Cartões em ecrãs pequenos -->
    <div class="space-y-3 md:hidden">
      <p v-if="loading" class="py-8 text-center text-sm text-muted">{{ t('A carregar movimentos...') }}</p>
      <p v-else-if="transactions.length === 0" class="py-8 text-center text-sm text-muted">
{{ t('Nenhum movimento encontrado com estes filtros.') }} </p>
      <TransactionMobileCard
        v-for="tx in transactions"
        :key="tx.id"
        :tx="tx"
        :categories="categories"
        :selected="isSelected(tx.id)"
        @toggle-select="toggleRowSelection"
        @change-category="handleQuickCategoryChange"
        @link="openLinkModal"
        @split="openSplitModal"
        @edit="openEditModal"
        @delete="handleDeleteTransaction"
      />
      <div class="flex items-center justify-between text-xs text-ink-2">
        <span>{{ t('{0} de {1} movimentos', [transactions.length, totalCount]) }}</span>
        <div class="flex gap-2">
          <button
            type="button"
            :disabled="pagination.offset === 0"
            class="min-h-[40px] rounded-md border border-line-strong px-3"
            @click="prevPage"
          >
{{ t('Anterior') }} </button>
          <button
            type="button"
            :disabled="pagination.offset + pagination.limit >= totalCount"
            class="min-h-[40px] rounded-md border border-line-strong px-3"
            @click="nextPage"
          >
{{ t('Seguinte') }} </button>
        </div>
      </div>
    </div>

    <div class="hidden bg-surface rounded-xl border border-line shadow-sm overflow-hidden md:block">
      <div class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="bg-surface-2 border-b border-line text-xs uppercase text-muted">
            <tr>
              <th class="px-3 py-3 w-10">
                <input
                  type="checkbox"
                  :checked="allOnPageSelected"
                  class="rounded border-line-strong"
                  :aria-label="t('Selecionar página')"
                  @change="toggleSelectAll"
                />
              </th>
              <SortableTh class="px-4 py-3" column="date" :label="t('Data')" :active-key="sortBy" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-4 py-3" column="description" :label="t('Descrição')" :active-key="sortBy" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-4 py-3" column="account" :label="t('Conta')" :active-key="sortBy" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-4 py-3" column="category" :label="t('Categoria')" :active-key="sortBy" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-4 py-3" column="type" :label="t('Tipo')" :active-key="sortBy" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-4 py-3" column="amount" align="right" :label="t('Valor')" :active-key="sortBy" :direction="sortDir" @sort="toggleSort" />
              <th class="px-4 py-3 text-right">{{ t('Ações') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr v-if="loading">
              <td colspan="8" class="px-4 py-8 text-center text-muted">{{ t('A carregar movimentos...') }}</td>
            </tr>
            <tr v-else-if="transactions.length === 0">
              <td colspan="8" class="px-4 py-8 text-center text-muted">{{ t('Nenhum movimento encontrado com estes filtros.') }}</td>
            </tr>
            <tr v-for="tx in transactions" :key="tx.id" class="hover:bg-surface-2">
              <td class="px-3 py-3">
                <input
                  type="checkbox"
                  :checked="isSelected(tx.id)"
                  class="rounded border-line-strong"
                  @change="toggleRowSelection(tx.id)"
                />
              </td>
              <td class="px-4 py-3 whitespace-nowrap text-ink-2">{{ formatDatePt(tx.date) }}</td>
              <td class="px-4 py-3 max-w-xs">
                <p class="font-medium text-ink truncate" :title="tx.description">{{ tx.description }}</p>
                <p v-if="tx.notes" class="text-xs text-muted truncate">{{ tx.notes }}</p>
                <div v-if="tx.person_name || (tx.tags && tx.tags.length)" class="mt-1 flex flex-wrap gap-1">
                  <span v-if="tx.person_name" class="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-xs font-medium">
                    {{ tx.person_name }}
                  </span>
                  <span
                    v-for="tag in (tx.tags || [])"
                    :key="tag.id"
                    class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-2 text-ink-2 border border-line text-xs font-semibold"
                  >
                    <span class="h-2 w-2 rounded-full" :style="{ backgroundColor: tag.color }" aria-hidden="true"></span>
                    #{{ tag.name }}
                  </span>
                </div>
              </td>
              <td class="px-4 py-3 whitespace-nowrap text-ink-2">{{ tx.account_name }}</td>
              <td class="px-4 py-3">
                <select
                  :value="tx.category_id || ''"
                  class="rounded-md border border-line bg-surface px-2 py-1 text-xs text-ink-2 focus:border-primary"
                  @change="handleQuickCategoryChange(tx, $event)"
                >
                  <option value="">{{ t('Sem categoria') }}</option>
                  <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
                </select>
              </td>
              <td class="px-4 py-3 whitespace-nowrap">
                <span class="px-2 py-0.5 rounded-full text-xs font-medium border" :class="getTransactionTypeMeta(tx.type).badgeClass">
                  {{ t(getTransactionTypeMeta(tx.type).label) }}
                </span>
                <span v-if="tx.linked_transaction_id" :title="t('Ligado a outro movimento')" class="ml-1 inline-flex text-muted">
                  <Link2 class="w-3.5 h-3.5" />
                </span>
              </td>
              <td class="px-4 py-3 whitespace-nowrap text-right font-semibold" :class="tx.amount >= 0 ? 'text-positive' : 'text-ink'">
                {{ formatSignedCents(tx.amount) }}
              </td>
              <td class="px-4 py-3 whitespace-nowrap text-right">
                <div class="inline-flex items-center gap-1.5">
                  <button :aria-label="t('Ligar a outro movimento (Transferência / Reembolso)')"
                    type="button"
                    :title="t('Ligar a outro movimento (Transferência / Reembolso)')"
                    class="p-1.5 rounded-md text-info-ink hover:bg-info-soft"
                    @click="openLinkModal(tx)"
                  >
                    <Link2 class="w-4 h-4" />
                  </button>
                  <button :aria-label="t('Dividir com pessoas')"
                    type="button"
                    :title="t('Dividir com pessoas')"
                    class="p-1.5 rounded-md text-accent hover:bg-accent-soft"
                    @click="openSplitModal(tx)"
                  >
                    <Users class="w-4 h-4" />
                  </button>
                  <button :aria-label="t('Editar movimento')"
                    type="button"
                    :title="t('Editar movimento')"
                    class="p-1.5 rounded-md text-ink-2 hover:bg-surface-2"
                    @click="openEditModal(tx)"
                  >
                    <Pencil class="w-4 h-4" />
                  </button>
                  <button :aria-label="t('Eliminar')"
                    type="button"
                    :title="t('Eliminar')"
                    class="p-1.5 rounded-md text-negative hover:bg-negative-soft"
                    @click="handleDeleteTransaction(tx)"
                  >
                    <Trash2 class="w-4 h-4" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="px-4 py-3 border-t border-line flex items-center justify-between text-xs text-ink-2">
        <span>{{ t('A mostrar {0} de {1} movimentos', [transactions.length, totalCount]) }}</span>
        <div class="flex gap-2">
          <button
            type="button"
            :disabled="pagination.offset === 0"
            class="rounded-md border border-line-strong px-3 py-1"
            @click="prevPage"
          >
{{ t('Anterior') }} </button>
          <button
            type="button"
            :disabled="pagination.offset + pagination.limit >= totalCount"
            class="rounded-md border border-line-strong px-3 py-1"
            @click="nextPage"
          >
{{ t('Seguinte') }} </button>
        </div>
      </div>
    </div>

    <TransactionFormModal
      :open="showTxModal"
      :transaction="editingTx"
      :accounts="accounts"
      :categories="categories"
      :people="people"
      :tags="tags"
      :busy="txBusy"
      :submit-error="txSubmitError"
      @close="showTxModal = false; resetTxSave()"
      @save="handleSaveTransaction"
    />

    <InternalTransferModal
      :open="showTransferModal"
      :accounts="accounts"
      :busy="transferBusy"
      :submit-error="transferSubmitError"
      @close="showTransferModal = false; resetTransferSave()"
      @save="handleSaveTransfer"
    />

    <SplitTransactionModal
      :open="showSplitModal"
      :transaction="splittingTx"
      :people="people"
      :busy="splitBusy"
      :submit-error="splitSubmitError"
      @close="showSplitModal = false; resetSplitSave()"
      @save="handleSaveSplit"
    />

    <LinkTransactionsModal
      :open="showLinkModal"
      :transaction="linkingTx"
      :busy="linkBusy"
      :submit-error="linkSubmitError"
      @close="showLinkModal = false; resetLinkSave()"
      @save="handleSaveLink"
    />

    <UncategorizedGroupsModal
      :open="showGroupsModal"
      :categories="categories"
      @close="showGroupsModal = false"
      @applied="loadTransactions"
    />
  </div>
</template>