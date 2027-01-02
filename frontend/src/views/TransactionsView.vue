<script setup>
// Imports
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { transactionService } from '../services/transactionService.js';
import { accountService } from '../services/accountService.js';
import { categoryService } from '../services/categoryService.js';
import { personService } from '../services/personService.js';
import { tagService } from '../services/tagService.js';
import { formatCents, formatSignedCents } from '../utils/formatters.js';
import TransactionFiltersBar from '../components/transactions/TransactionFiltersBar.vue';
import TransactionBulkBar from '../components/transactions/TransactionBulkBar.vue';
import RuleSuggestionBanner from '../components/transactions/RuleSuggestionBanner.vue';
import TransactionFormModal from '../components/transactions/TransactionFormModal.vue';
import TransactionMobileCard from '../components/transactions/TransactionMobileCard.vue';
import InternalTransferModal from '../components/transactions/InternalTransferModal.vue';
import SplitTransactionModal from '../components/transactions/SplitTransactionModal.vue';
import LinkTransactionsModal from '../components/transactions/LinkTransactionsModal.vue';
import UncategorizedGroupsModal from '../components/transactions/UncategorizedGroupsModal.vue';
import { useSortable } from '../composables/useSortable.js';
import UiAlert from '../components/ui/UiAlert.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiCard from '../components/ui/UiCard.vue';
import UiEmptyState from '../components/ui/UiEmptyState.vue';
import UiErrorState from '../components/ui/UiErrorState.vue';
import UiLoadingState from '../components/ui/UiLoadingState.vue';
import UiSelect from '../components/ui/UiSelect.vue';
import UiSegmentedControl from '../components/ui/UiSegmentedControl.vue';
import { useTransactionSelection } from '../composables/useTransactionSelection.js';
import TransactionsTable from '../components/transactions/TransactionsTable.vue';
import TransactionsActionsHeader from '../components/transactions/TransactionsActionsHeader.vue';
import { createRequestSequencer } from '../utils/requestSequence.js';
import { parseTransactionsQuery, transactionsQuery } from '../utils/queryState.ts';
import { useActionBusy } from '../composables/useActionBusy.js';
import { useTransactionBulkActions } from '../composables/useTransactionBulkActions.js';
import { useTransactionModals } from '../composables/useTransactionModals.js';
import { useTransactionQuickActions } from '../composables/useTransactionQuickActions.js';

// Variables
const route = useRoute();
const router = useRouter();
const initialState = parseTransactionsQuery(route.query);
const transactions = ref([]);
const totalCount = ref(0);
const filteredSummary = ref({ income: 0, expense: 0, net: 0 });
const accounts = ref([]);
const categories = ref([]);
const people = ref([]);
const tags = ref([]);
const loading = ref(true);
const isMobileLayout = ref(typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches);
let mobileLayoutQuery = null;
function syncMobileLayout(event) { isMobileLayout.value = event.matches; }
const feedbackMessage = ref('');
const errorMessage = ref('');

const pagination = reactive({ limit: initialState.limit, offset: initialState.offset });
const { sortKey: sortBy, sortDir, toggleSort, setSort } = useSortable({
  key: 'transactions',
  columns: {
    date: { defaultDir: 'desc' }, description: {}, account: {},
    category: {}, type: {}, amount: { defaultDir: 'desc' }
  },
  defaultSort: { key: 'date', dir: 'desc' },
  onChange: () => { pagination.offset = 0; syncQuery(); loadTransactions(true); }
});

setSort(initialState.sortBy, initialState.sortDir);
const filters = reactive(initialState.filters);


const {
  selectedIds, allFilteredSelected, excludedIds,
  selectedCount, isSelected, allOnPageSelected,
  clearSelection, toggleSelectAll, selectAllFiltered, toggleRowSelection, removeFromSelection
} = useTransactionSelection(transactions, totalCount);

// Helper Methods
function syncQuery() {
  const query = transactionsQuery({ filters, sortBy: sortBy.value, sortDir: sortDir.value, limit: pagination.limit, offset: pagination.offset });
  if (JSON.stringify(query) !== JSON.stringify(route.query)) router.replace({ query });
}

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

let feedbackTimer = null;
function showTemporaryFeedback(message) {
  feedbackMessage.value = message;
  clearTimeout(feedbackTimer); // timer anterior não apaga a mensagem nova
  feedbackTimer = setTimeout(() => { feedbackMessage.value = ''; }, 6000);
}
const { isBusy, run: runBusy } = useActionBusy();
const bulkBusy = () => isBusy('bulk');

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

const txSeq = createRequestSequencer();
async function loadTransactions(clear = false) {
  const token = txSeq.next();
  loading.value = true;
  errorMessage.value = '';
  if (clear) clearSelection();
  try {
    const res = await transactionService.getAll(buildApiFilters());
    if (!txSeq.isCurrent(token)) return;
    // Clamp: eliminar o último da página não deixa página vazia.
    if (res.items.length === 0 && res.total > 0 && pagination.offset >= res.total) {
      pagination.offset = Math.floor((res.total - 1) / pagination.limit) * pagination.limit;
      return loadTransactions(clear);
    }
    transactions.value = res.items;
    totalCount.value = res.total;
    filteredSummary.value = res.summary || { income: 0, expense: 0, net: 0 };
  } catch (error) {
    if (txSeq.isCurrent(token)) errorMessage.value = error.message;
  } finally {
    if (txSeq.isCurrent(token)) loading.value = false;
  }
}

// Âmbito visível dos totais (todos os filtrados, não só a página).
import { computed } from 'vue';
const pageSizeOptions = [40, 100, 200].map((value) => ({ value, label: String(value) }));
const dateSortOptions = computed(() => [
  { value: 'desc', label: t('Mais recentes primeiro') },
  { value: 'asc', label: t('Mais antigos primeiro') }
]);
const dateSortValue = computed(() => (sortBy.value === 'date' ? sortDir.value : ''));
function onDateSortChange(dir) {
  setSort('date', dir);
  applyFilters();
}
const balanceContext = computed(() => filteredSummary.value.balance_context || null);
const balanceComparable = computed(() => !filters.search && !filters.categoryId && !filters.type
  && !filters.personId && !filters.tagId && !filters.startDate && !filters.endDate
  && !filters.year && !filters.uncategorized);
const totalsScope = computed(() => {
  const period = filters.year
    ? t('ano {0}', [filters.year])
    : (filters.startDate || filters.endDate)
      ? t('{0} a {1}', [filters.startDate || '…', filters.endDate || '…'])
      : t('todo o histórico');
  return t('Totais de todos os {0} movimentos filtrados ({1}), não só desta página.', [totalCount.value, period]);
});

function applyFilters() {
  pagination.offset = 0;
  syncQuery();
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
  setSort('date', 'desc');
  applyFilters();
}

function nextPage() {
  if (pagination.offset + pagination.limit < totalCount.value) {
    pagination.offset += pagination.limit;
    syncQuery();
    loadTransactions();
  }
}

function prevPage() {
  if (pagination.offset > 0) {
    pagination.offset = Math.max(0, pagination.offset - pagination.limit);
    syncQuery();
    loadTransactions();
  }
}

const {
  showTxModal, editingTx, showTransferModal, showSplitModal, splittingTx,
  showLinkModal, linkingTx, showGroupsModal,
  txBusy, txSubmitError, resetTxSave, transferBusy, transferSubmitError, resetTransferSave,
  splitBusy, splitSubmitError, resetSplitSave, linkBusy, linkSubmitError, resetLinkSave,
  openCreateModal, openEditModal, openSplitModal, openLinkModal,
  handleSaveTransaction, handleSaveTransfer, handleSaveSplit, handleSaveLink
} = useTransactionModals({ loadTransactions, showTemporaryFeedback });

// Ações em lote vivem em composables/useTransactionBulkActions.js
// (ADR 006); dependências injetadas, comportamento inalterado.
const {
  lastBulkBatchId, undoBulk,
  handleBulkCategory, handleBulkType, handleBulkTag, handleBulkDelete
} = useTransactionBulkActions({
  t,
  selection: { selectedIds, allFilteredSelected, excludedIds, selectedCount, clearSelection },
  buildApiFilters, runBusy, loadTransactions, showTemporaryFeedback, errorMessage
});

const {
  ruleSuggestion, savingRule, autoLinking, autoOrganizing,
  handleQuickCategoryChange, handleSaveQuickRule,
  handleAutoLinkTransfers, handleAutoOrganizeAll, handleDeleteTransaction
} = useTransactionQuickActions({
  categories, errorMessage, runBusy, loadTransactions, loadReferenceData,
  showTemporaryFeedback, removeFromSelection
});

watch(() => route.query, (query) => {
  const next = parseTransactionsQuery(query);
  const current = { filters: { ...filters }, sortBy: sortBy.value, sortDir: sortDir.value, limit: pagination.limit, offset: pagination.offset };
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  Object.assign(filters, next.filters);
  setSort(next.sortBy, next.sortDir);
  pagination.limit = next.limit;
  pagination.offset = next.offset;
  loadTransactions(true);
});

// Lifecycle
function onEscapeClear(event) {
  if (event.key !== 'Escape' || selectedCount.value === 0) return;
  if (document.querySelector('[aria-modal="true"]')) return;
  if (event.target instanceof HTMLElement && event.target.matches('input, textarea, select')) return;
  clearSelection();
  showTemporaryFeedback(t('Seleção limpa.'));
}
onMounted(async () => {
  mobileLayoutQuery = window.matchMedia('(max-width: 767px)'); isMobileLayout.value = mobileLayoutQuery.matches; mobileLayoutQuery.addEventListener?.('change', syncMobileLayout);
  window.addEventListener('keydown', onEscapeClear);
  await Promise.allSettled([loadReferenceData(), loadTransactions()]);
});
onUnmounted(() => { mobileLayoutQuery?.removeEventListener?.('change', syncMobileLayout); window.removeEventListener('keydown', onEscapeClear); clearTimeout(feedbackTimer); });
</script>

<template>
  <div class="space-y-5">
    <TransactionsActionsHeader
      :auto-organizing="autoOrganizing"
      :auto-linking="autoLinking"
      @auto-organize="handleAutoOrganizeAll"
      @groups="showGroupsModal = true"
      @auto-link="handleAutoLinkTransfers"
      @transfer="showTransferModal = true"
      @create="openCreateModal"
    />

    <TransactionFiltersBar
      :filters="filters"
      :accounts="accounts"
      :categories="categories"
      :people="people"
      :tags="tags"
      @apply="applyFilters"
      @reset="resetFilters"
    />
    <p class="text-sm text-muted">{{ totalsScope }}</p>
    <UiCard as="section" :padded="false" class="grid grid-cols-3 gap-2 px-4 py-3 text-center sm:text-left"
      :aria-label="t('Totais dos movimentos filtrados')">
      <div><p class="text-xs text-muted">{{ t('Entradas') }}</p><p class="font-bold tabular-nums text-positive">{{ formatCents(filteredSummary.income) }}</p></div>
      <div><p class="text-xs text-muted">{{ t('Despesas') }}</p><p class="font-bold tabular-nums text-negative">{{ formatCents(filteredSummary.expense) }}</p></div>
      <div><p class="text-xs text-muted">{{ t('Balanço Líquido') }}</p><p class="font-bold tabular-nums" :class="filteredSummary.net >= 0 ? 'text-positive' : 'text-negative'">{{ formatCents(filteredSummary.net) }}</p></div>
    </UiCard>
    <details v-if="balanceComparable && balanceContext" class="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink-2">
      <summary class="flex min-h-11 cursor-pointer items-center font-medium text-ink">{{ t('Porque é que o balanço difere do saldo atual?') }}</summary>
      <p class="tabular-nums">{{ t('Saldo inicial {0} + balanço sem transferências {1} + transferências excluídas {2} + ajuste do extrato {3} = saldo atual {4}.', [
        formatSignedCents(balanceContext.initial_balance),
        formatSignedCents(filteredSummary.net),
        formatSignedCents(balanceContext.transfer_net),
        formatSignedCents(balanceContext.statement_adjustment),
        formatSignedCents(balanceContext.current_balance)
      ]) }}</p>
    </details>
    <div class="flex flex-wrap items-center gap-2 text-sm">
      <div class="flex items-center gap-2">
        <span aria-hidden="true">{{ t('Por página') }}</span>
        <UiSelect v-model="pagination.limit" :aria-label="t('Por página')"
          :options="pageSizeOptions" input-class="w-auto px-2 shadow-none" @change="applyFilters" />
      </div>
      <UiSegmentedControl variant="primary" :model-value="dateSortValue"
        :options="dateSortOptions" :aria-label="t('Ordenar por data')" @change="onDateSortChange" />
      <span role="status">{{ totalCount }} {{ t('movimentos no total') }}</span>
      <UiButton v-if="totalCount > transactions.length && !allFilteredSelected" variant="ghost"
        class="px-2 text-sm font-medium underline underline-offset-4"
        :title="t('Seleciona também as páginas não visíveis; ações em lote sobre esta seleção pedem confirmação explícita.')"
        @click="selectAllFiltered">
        {{ t('Selecionar todos os {0} filtrados', [totalCount]) }}
      </UiButton>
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
      :busy="bulkBusy()"
      @apply-category="handleBulkCategory"
      @apply-type="handleBulkType"
      @apply-tag="handleBulkTag"
      @delete-selected="handleBulkDelete"
      @clear="clearSelection"
    />

    <UiAlert v-if="feedbackMessage || lastBulkBatchId" variant="success"
      class="flex flex-wrap items-center gap-3 rounded-lg p-3 text-sm">
      <span>{{ feedbackMessage }}</span>
      <UiButton v-if="lastBulkBatchId" class="border-positive-line px-3 font-medium text-ink"
        :disabled="isBusy('bulk-undo')" :loading="isBusy('bulk-undo')" @click="undoBulk">
        {{ isBusy('bulk-undo') ? t('A desfazer…') : t('Desfazer lote') }}
      </UiButton>
    </UiAlert>

    <UiErrorState v-if="errorMessage" :message="errorMessage" autofocus
      :retry-label="t('Tentar outra vez')" @retry="loadTransactions()" />

    <!-- Cartões em ecrãs pequenos -->
    <div v-if="isMobileLayout" class="space-y-3">
      <UiLoadingState v-if="loading" :label="t('A carregar movimentos...')" />
      <UiEmptyState v-else-if="transactions.length === 0"
        :title="t('Nenhum movimento encontrado com estes filtros.')" />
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
        <span>{{ totalCount ? pagination.offset + 1 : 0 }}–{{ pagination.offset + transactions.length }} / {{ totalCount }}</span>
        <div class="flex gap-2">
          <UiButton class="rounded-md px-3" :disabled="pagination.offset === 0"
            @click="prevPage">{{ t('Anterior') }}</UiButton>
          <UiButton class="rounded-md px-3"
            :disabled="pagination.offset + pagination.limit >= totalCount"
            @click="nextPage">{{ t('Seguinte') }}</UiButton>
        </div>
      </div>
    </div>

    <TransactionsTable v-else
      :transactions="transactions"
      :categories="categories"
      :loading="loading"
      :sort-by="sortBy"
      :sort-dir="sortDir"
      :all-on-page-selected="allOnPageSelected"
      :is-selected="isSelected"
      :pagination="pagination"
      :total-count="totalCount"
      @toggle-select-all="toggleSelectAll"
      @sort="toggleSort"
      @toggle-row="toggleRowSelection"
      @change-category="handleQuickCategoryChange"
      @link="openLinkModal"
      @split="openSplitModal"
      @edit="openEditModal"
      @delete="handleDeleteTransaction"
      @prev="prevPage"
      @next="nextPage"
    />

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