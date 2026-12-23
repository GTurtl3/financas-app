<script setup>
// Imports
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import { planningService } from '../services/planningService.js';
import PlanningForecastPanel from '../components/planning/PlanningForecastPanel.vue';
import PlanningReconcilePanel from '../components/planning/PlanningReconcilePanel.vue';
import PlanningBudgetsPanel from '../components/planning/PlanningBudgetsPanel.vue';
import PlanningRecurringPanel from '../components/planning/PlanningRecurringPanel.vue';
import PlanningBillsPanel from '../components/planning/PlanningBillsPanel.vue';
import { budgetService } from '../services/budgetService.js';
import { accountService } from '../services/accountService.js';
import { categoryService } from '../services/categoryService.js';
import { personService } from '../services/personService.js';
import { tagService } from '../services/tagService.js';
import { parseEurosToCents, centsToEuroInput } from '../utils/formatters.js';
import { createRequestSequencer } from '../utils/requestSequence.js';
import { useActionBusy } from '../composables/useActionBusy.js';
import { useListControls } from '../composables/useListControls.js';
import UiButton from '../components/ui/UiButton.vue';
import UiAlert from '../components/ui/UiAlert.vue';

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
      <UiButton variant="ghost"
        v-for="tab in tabs"
        :key="tab.id"
       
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
      </UiButton>
    </div>

    <UiAlert variant="error" v-if="errorMessage" class="p-3 text-sm">
      {{ errorMessage }}
    </UiAlert>
    <UiAlert variant="success" v-if="successMessage" class="p-3 text-sm">
      {{ successMessage }}
    </UiAlert>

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
    <PlanningRecurringPanel
      v-else-if="activeTab === 'RECURRING'"
      :form="recurringForm" :accounts="accounts" :categories="categories"
      :tags="tags" :people="people" :items="recurring"
      :visible-items="visibleRecurring" :editing-id="editingRecurringId"
      :busy-keys="busyKeys" :periodicity-label="periodicityLabel"
      v-model:query="recQuery" v-model:sort-value="recSort" v-model:page="recPage"
      :sort-dir="recSortDir" :sort-options="recurringSortOptions"
      :total="recTotal" :total-pages="recPages"
      @submit="submitRecurring" @reset="resetRecurringForm"
      @generate-bill="generateBill" @edit="startEditRecurring"
      @remove="removeRecurring" @toggle-sort-dir="toggleRecSortDir"
    />

    <!-- Faturas -->
    <PlanningBillsPanel
      v-else-if="activeTab === 'BILLS'"
      :form="billForm" :accounts="accounts" :categories="categories"
      :tags="tags" :people="people" :items="bills"
      :visible-items="visibleBills" :editing-id="editingBillId"
      :busy-keys="busyKeys" :status-label="billStatusLabel"
      v-model:query="billQuery" v-model:sort-value="billSort" v-model:page="billPage"
      :sort-dir="billSortDir" :sort-options="billSortOptions"
      :total="billTotal" :total-pages="billPages"
      @submit="submitBill" @reset="resetBillForm"
      @set-status="setBillStatus" @edit="startEditBill"
      @remove="removeBill" @toggle-sort-dir="toggleBillSortDir"
    />

    <!-- Reconciliação -->
    <PlanningReconcilePanel
      v-else
      :suggestions="suggestions"
      :busy-keys="busyKeys"
      @confirm-match="confirmMatch"
    />
  </div>
</template>
