<script setup>
// Imports
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { Plus, Trash2, Pencil, Check } from 'lucide-vue-next';
import { planningService } from '../services/planningService.js';
import PlanningForecastPanel from '../components/planning/PlanningForecastPanel.vue';
import PlanningReconcilePanel from '../components/planning/PlanningReconcilePanel.vue';
import PlanningBudgetsPanel from '../components/planning/PlanningBudgetsPanel.vue';
import { budgetService } from '../services/budgetService.js';
import { accountService } from '../services/accountService.js';
import { categoryService } from '../services/categoryService.js';
import { personService } from '../services/personService.js';
import { tagService } from '../services/tagService.js';
import { formatCents, formatLocaleNumber, formatSignedCents, formatDatePt, parseEurosToCents, centsToEuroInput } from '../utils/formatters.js';
import { createRequestSequencer } from '../utils/requestSequence.js';
import { useActionBusy } from '../composables/useActionBusy.js';
import { useListControls } from '../composables/useListControls.js';
import ListControls from '../components/layout/ListControls.vue';

// Variables
const route = useRoute();
const initialTab = ['FORECAST', 'BUDGETS', 'RECURRING', 'BILLS', 'RECONCILE'].includes(route.query.tab)
  ? route.query.tab : 'FORECAST';
const activeTab = ref(initialTab);
const horizonDays = ref(90);
const forecast = ref(null);
const recurring = ref([]);
const bills = ref([]);
const suggestions = ref([]);
const budgetStatus = ref(null);
const editingBudgetId = ref(null);
const accounts = ref([]);
const categories = ref([]);
const people = ref([]);
const tags = ref([]);
const errorMessage = ref('');
const successMessage = ref('');
const editingRecurringId = ref(null);
const editingBillId = ref(null);

const recurringForm = reactive({
  name: '', amountEuros: '', periodicity: 'MONTHLY', interval_count: 1,
  next_due_date: '', account_id: '', category_id: '', tag_id: '', person_id: '',
  match_keywords: '', is_active: true
});

const billForm = reactive({
  name: '', amountEuros: '', due_date: '', account_id: '', category_id: '',
  tag_id: '', person_id: ''
});

// computed: os rótulos têm de seguir a troca de idioma (lazy i18n).
const periodicityLabel = computed(() => ({
  WEEKLY: t('Semanal'), MONTHLY: t('Mensal'), QUARTERLY: t('Trimestral'), YEARLY: t('Anual')
}));

const billStatusLabel = computed(() => ({
  PENDING: t('Pendente'), PAID: t('Paga'), CANCELLED: t('Cancelada'), OVERDUE: t('Em atraso')
}));

const tabs = [
  { id: 'FORECAST', label: 'Previsão' },
  { id: 'BUDGETS', label: 'Orçamentos' },
  { id: 'RECURRING', label: 'Recorrentes & Subscrições' },
  { id: 'BILLS', label: 'Faturas' },
  { id: 'RECONCILE', label: 'Reconciliação' }
];

const pendingBills = computed(() => bills.value.filter((b) => b.status === 'PENDING'));

const budgetForm = reactive({
  targetType: 'CATEGORY', category_id: '', tag_id: '', limitEuros: '', rollover_enabled: false
});

// Helper Methods
let successTimer = null;
function showSuccess(msg) {
  errorMessage.value = '';
  successMessage.value = msg;
  clearTimeout(successTimer);
  successTimer = setTimeout(() => { successMessage.value = ''; }, 5000);
}
const { busyKeys, isBusy, run: runBusy } = useActionBusy();
const recurringSortOptions = [
  { value: 'name', label: 'Nome', get: (i) => i.name },
  { value: 'next', label: 'Próxima data', get: (i) => i.next_due_date },
  { value: 'amount', label: 'Valor', get: (i) => i.amount }
];
const { query: recQuery, sortValue: recSort, sortDir: recSortDir, page: recPage, visibleRows: visibleRecurring, totalFiltered: recTotal, totalPages: recPages, toggleSortDir: toggleRecSortDir } =
  useListControls(recurring, { searchText: (i) => `${i.name} ${i.category_name || ''} ${i.account_name || ''}`, sortOptions: recurringSortOptions, pageSize: 20 });
const billSortOptions = [
  { value: 'due', label: 'Prazo', get: (b) => b.due_date },
  { value: 'name', label: 'Nome', get: (b) => b.name },
  { value: 'amount', label: 'Valor', get: (b) => b.amount },
  { value: 'status', label: 'Estado', get: (b) => b.effective_status }
];
const { query: billQuery, sortValue: billSort, sortDir: billSortDir, page: billPage, visibleRows: visibleBills, totalFiltered: billTotal, totalPages: billPages, toggleSortDir: toggleBillSortDir } =
  useListControls(bills, { searchText: (b) => `${b.name} ${b.account_name || ''} ${b.recurring_name || ''}`, sortOptions: billSortOptions, pageSize: 20 });
const budgetSortOptions = [
  { value: 'name', label: 'Nome', get: (i) => i.name },
  { value: 'percent', label: 'Percentagem do limite', get: (i) => i.percent },
  { value: 'spent', label: 'Gasto', get: (i) => i.spent },
  { value: 'remaining', label: 'Em falta', get: (i) => i.remaining }
];
const { query: budgetQuery, sortValue: budgetSort, sortDir: budgetSortDir, page: budgetPage, visibleRows: visibleBudgets, totalFiltered: budgetTotal, totalPages: budgetPages, toggleSortDir: toggleBudgetSortDir } =
  useListControls(() => budgetStatus.value?.items ?? [], { searchText: (i) => i.name, sortOptions: budgetSortOptions, pageSize: 20 });

function showError(error) {
  successMessage.value = '';
  errorMessage.value = error.message || String(error);
}

function optionalId(value) {
  return value === '' ? null : Number(value);
}

const planningSeq = createRequestSequencer();
async function loadAll() {
  const token = planningSeq.next();
  errorMessage.value = '';
  // allSettled: uma falha não esconde as outras 8 secções; o erro diz o quê.
  const jobs = [
    [t('previsão'), () => planningService.getForecast(horizonDays.value), (v) => { forecast.value = v; }],
    [t('recorrentes'), () => planningService.getRecurring(), (v) => { recurring.value = v; }],
    [t('faturas'), () => planningService.getBills(), (v) => { bills.value = v; }],
    [t('reconciliação'), () => planningService.getReconcileSuggestions(), (v) => { suggestions.value = v; }],
    [t('orçamentos'), () => budgetService.getStatus(), (v) => { budgetStatus.value = v; }],
    [t('contas'), () => accountService.getAll(), (v) => { accounts.value = v; }],
    [t('categorias'), () => categoryService.getAll(), (v) => { categories.value = v; }],
    [t('perfis'), () => personService.getAll(), (v) => { people.value = v; }],
    [t('tags'), () => tagService.getAll(), (v) => { tags.value = v; }]
  ];
  const results = await Promise.allSettled(jobs.map(([, run]) => run()));
  if (!planningSeq.isCurrent(token)) return;
  const failed = [];
  results.forEach((result, i) => {
    if (result.status === 'fulfilled') jobs[i][2](result.value);
    else failed.push(jobs[i][0]);
  });
  if (failed.length) {
    errorMessage.value = t('Não foi possível carregar: {0}. O resto está atualizado.', [failed.join(', ')]);
  }
}

const horizonSeq = createRequestSequencer();
async function changeHorizon(days) {
  horizonDays.value = days;
  errorMessage.value = '';
  const token = horizonSeq.next();
  try {
    const data = await planningService.getForecast(days);
    if (!horizonSeq.isCurrent(token)) return;
    forecast.value = data;
  } catch (error) {
    if (horizonSeq.isCurrent(token)) showError(error);
  }
}

function resetRecurringForm() {
  editingRecurringId.value = null;
  Object.assign(recurringForm, {
    name: '', amountEuros: '', periodicity: 'MONTHLY', interval_count: 1,
    next_due_date: '', account_id: '', category_id: '', tag_id: '', person_id: '',
    match_keywords: '', is_active: true
  });
}

async function submitRecurring() {
  errorMessage.value = '';
  if (parseEurosToCents(recurringForm.amountEuros) === null) { errorMessage.value = t('Valor do recorrente inválido.'); return; }
  await runBusy('recurring-save', async () => {
  const payload = {
    name: recurringForm.name,
    amount: parseEurosToCents(recurringForm.amountEuros),
    periodicity: recurringForm.periodicity,
    interval_count: Number(recurringForm.interval_count) || 1,
    next_due_date: recurringForm.next_due_date,
    account_id: optionalId(recurringForm.account_id),
    category_id: optionalId(recurringForm.category_id),
    tag_id: optionalId(recurringForm.tag_id),
    person_id: optionalId(recurringForm.person_id),
    match_keywords: recurringForm.match_keywords || null,
    is_active: recurringForm.is_active
  };
  try {
    if (editingRecurringId.value) {
      await planningService.updateRecurring(editingRecurringId.value, payload);
      showSuccess(t('Pagamento recorrente atualizado.'));
    } else {
      await planningService.createRecurring(payload);
      showSuccess(t('Pagamento recorrente criado.'));
    }
    resetRecurringForm();
    await loadAll();
  } catch (error) {
    showError(error);
  }
  });
}

function startEditRecurring(item) {
  editingRecurringId.value = item.id;
  Object.assign(recurringForm, {
    name: item.name,
    amountEuros: centsToEuroInput(item.amount),
    periodicity: item.periodicity,
    interval_count: item.interval_count,
    next_due_date: item.next_due_date,
    account_id: item.account_id || '',
    category_id: item.category_id || '',
    tag_id: item.tag_id || '',
    person_id: item.person_id || '',
    match_keywords: item.match_keywords || '',
    is_active: Boolean(item.is_active)
  });
}

async function removeRecurring(item) {
  if (!window.confirm(t('Eliminar o recorrente "{0}"?', [item.name]))) return;
  errorMessage.value = '';
  await runBusy(`recurring-delete:${item.id}`, async () => {
    try {
      await planningService.removeRecurring(item.id);
      if (editingRecurringId.value === item.id) resetRecurringForm();
      await loadAll();
    } catch (error) {
      showError(error);
    }
  });
}

async function generateBill(item) {
  errorMessage.value = '';
  await runBusy(`generate-bill:${item.id}`, async () => {
    try {
      await planningService.generateBill(item.id);
      showSuccess(t('Fatura gerada para "{0}".', [item.name]));
      await loadAll();
    } catch (error) {
      showError(error);
    }
  });
}

function resetBillForm() {
  editingBillId.value = null;
  Object.assign(billForm, {
    name: '', amountEuros: '', due_date: '', account_id: '',
    category_id: '', tag_id: '', person_id: ''
  });
}

async function submitBill() {
  errorMessage.value = '';
  if (parseEurosToCents(billForm.amountEuros) === null) { errorMessage.value = t('Valor da fatura inválido.'); return; }
  await runBusy('bill-save', async () => {
  const payload = {
    name: billForm.name,
    amount: parseEurosToCents(billForm.amountEuros),
    due_date: billForm.due_date,
    account_id: optionalId(billForm.account_id),
    category_id: optionalId(billForm.category_id),
    tag_id: optionalId(billForm.tag_id),
    person_id: optionalId(billForm.person_id)
  };
  try {
    if (editingBillId.value) {
      await planningService.updateBill(editingBillId.value, payload);
      showSuccess(t('Fatura atualizada.'));
    } else {
      await planningService.createBill(payload);
      showSuccess(t('Fatura criada.'));
    }
    resetBillForm();
    await loadAll();
  } catch (error) {
    showError(error);
  }
  });
}

function startEditBill(bill) {
  editingBillId.value = bill.id;
  Object.assign(billForm, {
    name: bill.name,
    amountEuros: centsToEuroInput(bill.amount),
    due_date: bill.due_date,
    account_id: bill.account_id || '',
    category_id: bill.category_id || '',
    tag_id: bill.tag_id || '',
    person_id: bill.person_id || ''
  });
}

async function setBillStatus(bill, status) {
  errorMessage.value = '';
  await runBusy(`bill-status:${bill.id}`, async () => {
    try {
      await planningService.updateBill(bill.id, { status });
      await loadAll();
    } catch (error) {
      showError(error);
    }
  });
}

async function removeBill(bill) {
  if (!window.confirm(t('Eliminar a fatura "{0}"?', [bill.name]))) return;
  errorMessage.value = '';
  await runBusy(`bill-delete:${bill.id}`, async () => {
    try {
      await planningService.removeBill(bill.id);
      if (editingBillId.value === bill.id) resetBillForm();
      await loadAll();
    } catch (error) {
      showError(error);
    }
  });
}

// Ações reais a partir da lista de previsão/alertas (APIs existentes).
async function markForecastBillPaid(billId, name) {
  errorMessage.value = '';
  await runBusy(`bill-status:${billId}`, async () => {
    try {
      await planningService.updateBill(billId, { status: 'PAID' });
      showSuccess(t('Fatura "{0}" marcada como paga.', [name]));
      await loadAll();
    } catch (error) { showError(error); }
  });
}
function editForecastRecurring(recurringId) {
  const item = recurring.value.find((r) => r.id === recurringId);
  if (!item) return;
  activeTab.value = 'RECURRING';
  startEditRecurring(item);
}
function editForecastBill(billId) {
  const bill = bills.value.find((b) => b.id === billId);
  if (!bill) return;
  activeTab.value = 'BILLS';
  startEditBill(bill);
}
function budgetTransactionsLink(item) {
  const month = budgetStatus.value?.month;
  const query = {};
  if (item.category_id) query.categoryId = item.category_id;
  if (item.tag_id) query.tagId = item.tag_id;
  if (month) {
    const [y, m] = month.split('-').map(Number);
    query.startDate = `${month}-01`;
    query.endDate = `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
  }
  return { path: '/movimentos', query };
}

async function confirmMatch(suggestion, match) {
  errorMessage.value = '';
  await runBusy(`confirm-match:${suggestion.expected.kind}:${suggestion.expected.id}:${match.transaction.id}`, async () => {
  try {
    await planningService.confirmReconcile({
      kind: suggestion.expected.kind,
      id: suggestion.expected.id,
      transaction_id: match.transaction.id
    });
    showSuccess(t('Reconciliado: "{0}".', [suggestion.expected.name]));
    await loadAll();
  } catch (error) {
    showError(error);
  }
  });
}

function resetBudgetForm() {
  editingBudgetId.value = null;
  Object.assign(budgetForm, {
    targetType: 'CATEGORY', category_id: '', tag_id: '', limitEuros: '', rollover_enabled: false
  });
}

async function submitBudget() {
  errorMessage.value = '';
  const limit = parseEurosToCents(budgetForm.limitEuros);
  if (limit === null || limit <= 0) { errorMessage.value = t('Limite mensal inválido.'); return; }
  await runBusy('budget-save', async () => {
  const payload = {
    category_id: budgetForm.targetType === 'CATEGORY' ? optionalId(budgetForm.category_id) : null,
    tag_id: budgetForm.targetType === 'TAG' ? optionalId(budgetForm.tag_id) : null,
    monthly_limit: parseEurosToCents(budgetForm.limitEuros),
    rollover_enabled: budgetForm.rollover_enabled
  };
  try {
    if (editingBudgetId.value) {
      await budgetService.update(editingBudgetId.value, payload);
      showSuccess(t('Orçamento atualizado.'));
    } else {
      await budgetService.create(payload);
      showSuccess(t('Orçamento criado.'));
    }
    resetBudgetForm();
    await loadAll();
  } catch (error) {
    showError(error);
  }
  });
}

function startEditBudget(item) {
  editingBudgetId.value = item.id;
  Object.assign(budgetForm, {
    targetType: item.category_id ? 'CATEGORY' : 'TAG',
    category_id: item.category_id || '',
    tag_id: item.tag_id || '',
    limitEuros: centsToEuroInput(item.monthly_limit),
    rollover_enabled: Boolean(item.rollover_enabled)
  });
}

async function removeBudget(item) {
  if (!window.confirm(t('Eliminar o orçamento de "{0}"?', [item.name]))) return;
  errorMessage.value = '';
  await runBusy(`budget-delete:${item.id}`, async () => {
    try {
      await budgetService.remove(item.id);
      if (editingBudgetId.value === item.id) resetBudgetForm();
      await loadAll();
    } catch (error) {
      showError(error);
    }
  });
}

// Lifecycle
onMounted(loadAll);
onUnmounted(() => clearTimeout(successTimer));
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-bold text-ink">{{ t('Planeamento') }}</h1>
      <p class="text-sm text-muted">
{{ t('Subscrições e pagamentos recorrentes, faturas por pagar e previsão de tesouraria') }} </p>
    </div>

    <div class="flex flex-wrap gap-2" role="group" :aria-label="t('Secções do planeamento')">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        :aria-pressed="activeTab === tab.id"
        class="min-h-[44px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors"
        :class="activeTab === tab.id
          ? 'bg-primary text-primary-ink'
          : 'bg-surface border border-line text-ink-2 hover:bg-surface-2'"
        @click="activeTab = tab.id"
      >
        {{ t(tab.label) }}
        <span v-if="tab.id === 'BILLS' && pendingBills.length" class="ml-1">({{ pendingBills.length }})</span>
        <span v-if="tab.id === 'RECONCILE' && suggestions.length" class="ml-1">({{ suggestions.length }})</span>
      </button>
    </div>

    <div v-if="errorMessage" role="alert" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-sm text-negative">
      {{ errorMessage }}
    </div>
    <div v-if="successMessage" role="status" class="rounded-lg bg-positive-soft border border-positive-line p-3 text-sm text-positive-strong">
      {{ successMessage }}
    </div>

    <!-- Previsão -->
    <PlanningForecastPanel
      v-if="activeTab === 'FORECAST' && forecast"
      :forecast="forecast"
      :horizon-days="horizonDays"
      @horizon="changeHorizon"
      @mark-paid="markForecastBillPaid"
      @edit-bill="editForecastBill"
      @edit-recurring="editForecastRecurring"
    />


    <!-- Orçamentos -->
    <PlanningBudgetsPanel
      v-else-if="activeTab === 'BUDGETS'"
      :form="budgetForm"
      :categories="categories"
      :tags="tags"
      :budget-status="budgetStatus"
      :visible-budgets="visibleBudgets"
      :editing-budget-id="editingBudgetId"
      :busy-keys="busyKeys"
      v-model:query="budgetQuery"
      v-model:sort-value="budgetSort"
      v-model:page="budgetPage"
      :sort-dir="budgetSortDir"
      :sort-options="budgetSortOptions"
      :total="budgetTotal"
      :total-pages="budgetPages"
      :transactions-link="budgetTransactionsLink"
      @submit="submitBudget"
      @reset="resetBudgetForm"
      @edit="startEditBudget"
      @remove="removeBudget"
      @toggle-sort-dir="toggleBudgetSortDir"
    />

    <!-- Recorrentes -->
    <section v-else-if="activeTab === 'RECURRING'" class="space-y-4">
      <form
        class="bg-surface-2 rounded-xl border border-line p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end"
        @submit.prevent="submitRecurring"
      >
        <div>
          <label for="rec-name" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Nome') }}</label>
          <input id="rec-name" v-model="recurringForm.name" type="text" required :placeholder="t('Ex.: Netflix, Renda, Salário')" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
        </div>
        <div>
          <label for="rec-amount" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Valor (€, negativo = despesa)') }}</label>
          <input id="rec-amount" v-model="recurringForm.amountEuros" type="text" inputmode="decimal" required placeholder="-12,99" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
        </div>
        <div>
          <label for="rec-periodicity" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Periodicidade') }}</label>
          <select id="rec-periodicity" v-model="recurringForm.periodicity" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
            <option value="WEEKLY">{{ t('Semanal') }}</option>
            <option value="MONTHLY">{{ t('Mensal') }}</option>
            <option value="QUARTERLY">{{ t('Trimestral') }}</option>
            <option value="YEARLY">{{ t('Anual') }}</option>
          </select>
        </div>
        <div>
          <label for="rec-next" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Próxima data') }}</label>
          <input id="rec-next" v-model="recurringForm.next_due_date" type="date" required class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
        </div>
        <div>
          <label for="rec-account" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Conta') }}</label>
          <select id="rec-account" v-model="recurringForm.account_id" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
            <option value="">{{ t('(Qualquer)') }}</option>
            <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
          </select>
        </div>
        <div>
          <label for="rec-category" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Categoria') }}</label>
          <select id="rec-category" v-model="recurringForm.category_id" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
            <option value="">{{ t('(Nenhuma)') }}</option>
            <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
          </select>
        </div>
        <div>
          <label for="rec-tag" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Tag') }}</label>
          <select id="rec-tag" v-model="recurringForm.tag_id" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
            <option value="">{{ t('(Nenhuma)') }}</option>
            <option v-for="tag in tags" :key="tag.id" :value="tag.id">#{{ tag.name }}</option>
          </select>
        </div>
        <div>
          <label for="rec-person" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Perfil') }}</label>
          <select id="rec-person" v-model="recurringForm.person_id" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
            <option value="">{{ t('(Nenhum)') }}</option>
            <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>
        <div class="sm:col-span-2">
          <label for="rec-keywords" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Palavras-chave p/ reconciliação (separadas por vírgula)') }}</label>
          <input id="rec-keywords" v-model="recurringForm.match_keywords" type="text" :placeholder="t('Ex.: NETFLIX, NETFLIX.COM')" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
        </div>
        <label class="inline-flex min-h-[44px] items-center gap-2 text-xs font-medium text-ink-2 cursor-pointer">
          <input v-model="recurringForm.is_active" type="checkbox" class="rounded border-line-strong" />
{{ t('Ativo') }} </label>
        <div class="flex gap-2">
          <button type="submit" :disabled="isBusy('recurring-save')" class="flex-1 min-h-[44px] rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover">
            {{ isBusy('recurring-save') ? t('A guardar…') : editingRecurringId ? t('Atualizar') : t('Adicionar') }}
          </button>
          <button v-if="editingRecurringId" type="button" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 text-xs text-ink-2" @click="resetRecurringForm">
{{ t('Cancelar') }} </button>
        </div>
      </form>

      <ListControls
        v-if="recurring.length"
        v-model:query="recQuery" v-model:sort-value="recSort" v-model:page="recPage"
        :sort-dir="recSortDir" :sort-options="recurringSortOptions" :total="recTotal" :total-pages="recPages"
        :search-label="t('Pesquisar recorrentes')" @toggle-sort-dir="toggleRecSortDir"
      />
      <div class="bg-surface rounded-xl border border-line shadow-sm overflow-hidden">
        <p v-if="recurring.length === 0" class="p-6 text-sm text-muted text-center">
{{ t('Sem pagamentos recorrentes. Adiciona subscrições, renda, salário…') }} </p>
        <ul v-else class="divide-y divide-line">
          <li v-for="item in visibleRecurring" :key="item.id" class="px-4 sm:px-5 py-3 flex items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="text-sm font-medium text-ink truncate">
                {{ item.name }}
                <span v-if="!item.is_active" class="ml-1 rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-muted">{{ t('Inativo') }}</span>
              </p>
              <p class="text-xs text-muted">
                {{ periodicityLabel[item.periodicity] }} {{ t('· próxima') }} {{ formatDatePt(item.next_due_date) }}
                <template v-if="item.account_name"> · {{ item.account_name }}</template>
                <template v-if="item.category_name"> · {{ item.category_name }}</template>
                <template v-if="item.tag_name"> · #{{ item.tag_name }}</template>
              </p>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <span
                class="mr-2 text-sm font-semibold tabular-nums"
                :class="item.amount >= 0 ? 'text-positive' : 'text-ink'"
              >{{ formatSignedCents(item.amount) }}</span>
              <button type="button" class="min-h-[44px] rounded-lg border border-line-strong px-2.5 text-xs text-ink-2 hover:bg-surface-2" :disabled="isBusy(`generate-bill:${item.id}`)" :aria-label="t('Gerar fatura de {0}', [item.name])" @click="generateBill(item)">
{{ t('Gerar fatura') }} </button>
              <button type="button" :aria-label="t('Editar {0}', [item.name])" class="min-w-[44px] min-h-[44px] flex items-center justify-center text-muted hover:text-ink" @click="startEditRecurring(item)">
                <Pencil class="w-4 h-4" aria-hidden="true" />
              </button>
              <button type="button" :disabled="isBusy(`recurring-delete:${item.id}`)" :aria-label="t('Eliminar {0}', [item.name])" class="min-w-11 min-h-11 flex items-center justify-center text-muted hover:text-negative" @click="removeRecurring(item)">
                <Trash2 class="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </li>
        </ul>
      </div>
    </section>

    <!-- Faturas -->
    <section v-else-if="activeTab === 'BILLS'" class="space-y-4">
      <form
        class="bg-surface-2 rounded-xl border border-line p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end"
        @submit.prevent="submitBill"
      >
        <div>
          <label for="bill-name" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Nome') }}</label>
          <input id="bill-name" v-model="billForm.name" type="text" required :placeholder="t('Ex.: Eletricidade, IMI')" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
        </div>
        <div>
          <label for="bill-amount" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Valor (€, negativo = a pagar)') }}</label>
          <input id="bill-amount" v-model="billForm.amountEuros" type="text" inputmode="decimal" required placeholder="-45,00" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
        </div>
        <div>
          <label for="bill-due" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Prazo') }}</label>
          <input id="bill-due" v-model="billForm.due_date" type="date" required class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
        </div>
        <div>
          <label for="bill-account" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Conta') }}</label>
          <select id="bill-account" v-model="billForm.account_id" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
            <option value="">{{ t('(Qualquer)') }}</option>
            <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
          </select>
        </div>
        <div>
          <label for="bill-category" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Categoria') }}</label>
          <select id="bill-category" v-model="billForm.category_id" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
            <option value="">{{ t('(Nenhuma)') }}</option>
            <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
          </select>
        </div>
        <div>
          <label for="bill-tag" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Tag') }}</label>
          <select id="bill-tag" v-model="billForm.tag_id" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
            <option value="">{{ t('(Nenhuma)') }}</option>
            <option v-for="tag in tags" :key="tag.id" :value="tag.id">#{{ tag.name }}</option>
          </select>
        </div>
        <div>
          <label for="bill-person" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Perfil') }}</label>
          <select id="bill-person" v-model="billForm.person_id" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
            <option value="">{{ t('(Nenhum)') }}</option>
            <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>
        <div class="flex gap-2">
          <button type="submit" :disabled="isBusy('bill-save')" class="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover">
            <Plus class="w-4 h-4" aria-hidden="true" /> {{ editingBillId ? t('Atualizar') : t('Adicionar fatura') }}
          </button>
          <button v-if="editingBillId" type="button" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 text-xs text-ink-2" @click="resetBillForm">
{{ t('Cancelar') }} </button>
        </div>
      </form>

      <ListControls
        v-if="bills.length"
        v-model:query="billQuery" v-model:sort-value="billSort" v-model:page="billPage"
        :sort-dir="billSortDir" :sort-options="billSortOptions" :total="billTotal" :total-pages="billPages"
        :search-label="t('Pesquisar faturas')" @toggle-sort-dir="toggleBillSortDir"
      />
      <div class="bg-surface rounded-xl border border-line shadow-sm overflow-hidden">
        <p v-if="bills.length === 0" class="p-6 text-sm text-muted text-center">{{ t('Sem faturas registadas.') }}</p>
        <ul v-else class="divide-y divide-line">
          <li v-for="bill in visibleBills" :key="bill.id" class="px-4 sm:px-5 py-3 flex items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="text-sm font-medium text-ink truncate">
                {{ bill.name }}
                <span
                  class="ml-1 rounded-full px-2 py-0.5 text-xs font-semibold"
                  :class="bill.effective_status === 'OVERDUE'
                    ? 'bg-negative-soft text-negative'
                    : bill.effective_status === 'PAID'
                      ? 'bg-positive-soft text-positive-strong'
                      : 'bg-surface-2 text-ink-2'"
                >{{ billStatusLabel[bill.effective_status] }}</span>
              </p>
              <p class="text-xs text-muted">
{{ t('Prazo') }} {{ formatDatePt(bill.due_date) }}
                <template v-if="bill.account_name"> · {{ bill.account_name }}</template>
                <template v-if="bill.recurring_name"> {{ t('· de') }} {{ bill.recurring_name }}</template>
              </p>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <span class="mr-2 text-sm font-semibold tabular-nums" :class="bill.amount >= 0 ? 'text-positive' : 'text-ink'">
                {{ formatSignedCents(bill.amount) }}
              </span>
              <button
                v-if="bill.status === 'PENDING'"
                type="button"
                class="min-h-[44px] inline-flex items-center gap-1 rounded-lg bg-positive-soft px-2.5 text-xs font-semibold text-positive-strong hover:bg-positive-soft"
                :disabled="isBusy(`bill-status:${bill.id}`)" :aria-label="t('Marcar fatura {0} como paga', [bill.name])"
                @click="setBillStatus(bill, 'PAID')"
              >
                <Check class="w-4 h-4" aria-hidden="true" /> {{ t('Paga') }} </button>
              <button type="button" :aria-label="t('Editar fatura {0}', [bill.name])" class="min-w-[44px] min-h-[44px] flex items-center justify-center text-muted hover:text-ink" @click="startEditBill(bill)">
                <Pencil class="w-4 h-4" aria-hidden="true" />
              </button>
              <button type="button" :disabled="isBusy(`bill-delete:${bill.id}`)" :aria-label="t('Eliminar fatura {0}', [bill.name])" class="min-w-11 min-h-11 flex items-center justify-center text-muted hover:text-negative" @click="removeBill(bill)">
                <Trash2 class="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </li>
        </ul>
      </div>
    </section>

    <!-- Reconciliação -->
    <PlanningReconcilePanel
      v-else
      :suggestions="suggestions"
      :busy-keys="busyKeys"
      @confirm-match="confirmMatch"
    />
  </div>
</template>
