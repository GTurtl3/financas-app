<script setup>
// Imports
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { onMounted, onUnmounted, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import { transactionService } from '../services/transactionService.js';
import { undoWithForce } from '../services/undoWithForce.js';
import { accountService } from '../services/accountService.js';
import { categoryService } from '../services/categoryService.js';
import { personService } from '../services/personService.js';
import { debtService } from '../services/debtService.js';
import { ruleService } from '../services/ruleService.js';
import { automationService } from '../services/automationService.js';
import { tagService } from '../services/tagService.js';
import { formatCents } from '../utils/formatters.js';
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
import ErrorSummary from '../components/layout/ErrorSummary.vue';
import { useModalSubmission } from '../composables/useModalSubmission.js';
import { useTransactionSelection } from '../composables/useTransactionSelection.js';
import TransactionsTable from '../components/transactions/TransactionsTable.vue';
import TransactionsActionsHeader from '../components/transactions/TransactionsActionsHeader.vue';
import { createRequestSequencer } from '../utils/requestSequence.js';
import { useActionBusy } from '../composables/useActionBusy.js';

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

// Filtros iniciais vindos de links (insights/orçamentos): ?search=&categoryId=&tagId=&startDate=&endDate=
const filters = reactive({
  search: typeof route.query.search === 'string' ? route.query.search : '',
  accountId: '',
  categoryId: typeof route.query.categoryId === 'string' ? route.query.categoryId : '',
  type: '',
  personId: '',
  tagId: typeof route.query.tagId === 'string' ? route.query.tagId : '',
  startDate: typeof route.query.startDate === 'string' ? route.query.startDate : '',
  endDate: typeof route.query.endDate === 'string' ? route.query.endDate : '',
  uncategorized: route.query.uncategorized === 'true',
  year: ''
});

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

const {
  selectedIds, allFilteredSelected, excludedIds,
  selectedCount, isSelected, allOnPageSelected,
  clearSelection, toggleSelectAll, selectAllFiltered, toggleRowSelection, removeFromSelection
} = useTransactionSelection(transactions, totalCount);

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

let feedbackTimer = null;
function showTemporaryFeedback(message) {
  feedbackMessage.value = message;
  clearTimeout(feedbackTimer); // timer anterior não apaga a mensagem nova
  feedbackTimer = setTimeout(() => { feedbackMessage.value = ''; }, 6000);
}
const { isBusy, run: runBusy } = useActionBusy();
const bulkBusy = () => isBusy('bulk');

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
  errorMessage.value = '';
  await runBusy(`quick-category:${tx.id}`, async () => {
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
    event.target.value = tx.category_id || '';
  }
  });
}

async function handleSaveQuickRule({ keyword, categoryId, categoryName }) {
  if (savingRule.value) return;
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
  errorMessage.value = '';
  await runBusy('bulk-undo', async () => {
    try {
      await undoWithForce((force) => transactionService.bulkUndo(lastBulkBatchId.value, force));
      lastBulkBatchId.value = null;
      clearSelection();
      await loadTransactions();
      showTemporaryFeedback(t('Lote desfeito.'));
    } catch (error) { errorMessage.value = error.message; }
  });
}
async function handleBulkCategory(categoryId) {
  if (!confirmBulk()) return;
  errorMessage.value = '';
  await runBusy('bulk', async () => {
  try {
    const res = await transactionService.bulkUpdate(bulkPayload({ category_id: categoryId }));
    lastBulkBatchId.value = res.batch_id;
    clearSelection();
    await loadTransactions();
    showTemporaryFeedback(t('Categoria atualizada em {0} movimento(s).', [res.updatedCount]));
  } catch (error) {
    errorMessage.value = error.message;
  }
  });
}

async function handleBulkType(type) {
  if (!confirmBulk()) return;
  errorMessage.value = '';
  await runBusy('bulk', async () => {
  try {
    const res = await transactionService.bulkUpdate(bulkPayload({ type }));
    lastBulkBatchId.value = res.batch_id;
    clearSelection();
    await loadTransactions();
    showTemporaryFeedback(t('Tipo atualizado em {0} movimento(s).', [res.updatedCount]));
  } catch (error) {
    errorMessage.value = error.message;
  }
  });
}

async function handleBulkTag(tagId) {
  if (!confirmBulk()) return;
  errorMessage.value = '';
  await runBusy('bulk', async () => {
  try {
    const res = await transactionService.bulkUpdate(bulkPayload({ add_tag_ids: [tagId] }));
    lastBulkBatchId.value = res.batch_id;
    clearSelection();
    await loadTransactions();
    showTemporaryFeedback(t('Tag adicionada a {0} movimento(s).', [res.updatedCount]));
  } catch (error) {
    errorMessage.value = error.message;
  }
  });
}

async function handleBulkDelete() {
  if (!window.confirm(t('Eliminar {0} movimento(s) selecionado(s)? Podes desfazer depois.', [selectedCount.value]))) return;
  errorMessage.value = '';
  await runBusy('bulk', async () => {
    try {
      const res = await transactionService.bulkDelete(bulkPayload({}));
      lastBulkBatchId.value = res.batch_id;
      clearSelection();
      await loadTransactions();
      showTemporaryFeedback(t('{0} movimento(s) eliminado(s).', [res.deletedCount]));
    } catch (error) { errorMessage.value = error.message; }
  });
}

async function handleAutoLinkTransfers() {
  if (autoLinking.value) return;
  if (!window.confirm(t('Procurar e ligar automaticamente pares de transferências internas (mesmo valor, sinais opostos, contas diferentes)? Os movimentos ligados deixam de contar como entrada/despesa.'))) return;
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
  if (autoOrganizing.value) return;
  if (!window.confirm(t('Auto-organizar tudo agora? Aplica as tuas regras explícitas e entidades conhecidas a movimentos sem categoria, cria/associa perfis e liga transferências internas. Heurísticas incertas continuam a aparecer como sugestões para confirmares.'))) return;
  autoOrganizing.value = true;
  errorMessage.value = '';
  try {
    const res = await automationService.autoOrganize();
    await Promise.all([loadReferenceData(), loadTransactions()]);
    const totalCat = res.rulesApplied + res.autoCategorized;
    showTemporaryFeedback(t(
      'Auto-organização concluída: {0} movimento(s) categorizados ({1} por regras, {2} entidades conhecidas), {3} perfil(is) criados, {4} movimento(s) associados a perfis e {5} transferência(s) ligadas.',
      [totalCat, res.rulesApplied, res.autoCategorized, res.profilesCreated, res.transactionsLinkedToProfiles, res.transfersLinked]
    ));
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    autoOrganizing.value = false;
  }
}

async function handleDeleteTransaction(tx) {
  if (!window.confirm(t('Eliminar "{0}" ({1})?', [tx.description, formatCents(tx.amount)]))) return;
  errorMessage.value = '';
  await runBusy(`delete:${tx.id}`, async () => {
    try {
      await transactionService.remove(tx.id);
      removeFromSelection(tx.id);
      await loadTransactions();
    } catch (error) {
      errorMessage.value = error.message;
    }
  });
}

// Lifecycle
function onEscapeClear(event) {
  if (event.key !== 'Escape' || selectedCount.value === 0) return;
  if (document.querySelector('[aria-modal="true"]')) return;
  if (event.target instanceof HTMLElement && event.target.matches('input, textarea, select')) return;
  clearSelection();
  showTemporaryFeedback(t('Seleção limpa.'));
}
onMounted(async () => {
  window.addEventListener('keydown', onEscapeClear);
  await Promise.allSettled([loadReferenceData(), loadTransactions()]);
});
onUnmounted(() => { window.removeEventListener('keydown', onEscapeClear); clearTimeout(feedbackTimer); });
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
    <section class="grid grid-cols-3 gap-2 rounded-xl border border-line bg-surface px-4 py-3 text-center sm:text-left" :aria-label="t('Totais dos movimentos filtrados')">
      <div><p class="text-xs text-muted">{{ t('Entradas') }}</p><p class="font-bold tabular-nums text-positive">{{ formatCents(filteredSummary.income) }}</p></div>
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
      :busy="bulkBusy()"
      @apply-category="handleBulkCategory"
      @apply-type="handleBulkType"
      @apply-tag="handleBulkTag"
      @delete-selected="handleBulkDelete"
      @clear="clearSelection"
    />

    <div v-if="feedbackMessage || lastBulkBatchId" class="flex flex-wrap items-center gap-3 rounded-lg bg-positive-soft border border-positive-line p-3 text-sm text-positive-strong" role="status">
      <span>{{ feedbackMessage }}</span>
      <button v-if="lastBulkBatchId" type="button" :disabled="isBusy('bulk-undo')" class="min-h-11 rounded-lg border border-positive-line bg-surface px-3 font-medium text-ink" @click="undoBulk">{{ isBusy('bulk-undo') ? t('A desfazer…') : t('Desfazer lote') }}</button>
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
            class="min-h-[44px] rounded-md border border-line-strong px-3"
            @click="prevPage"
          >
{{ t('Anterior') }} </button>
          <button
            type="button"
            :disabled="pagination.offset + pagination.limit >= totalCount"
            class="min-h-[44px] rounded-md border border-line-strong px-3"
            @click="nextPage"
          >
{{ t('Seguinte') }} </button>
        </div>
      </div>
    </div>

    <TransactionsTable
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