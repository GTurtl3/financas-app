<script setup>
// Imports
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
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
import { createRequestSequencer } from '../utils/requestSequence.js';
import { useActionBusy } from '../composables/useActionBusy.js';
import { useListControls } from '../composables/useListControls.js';
import { usePlanningForms } from '../composables/usePlanningForms.js';
import UiButton from '../components/ui/UiButton.vue';
import UiAlert from '../components/ui/UiAlert.vue';
import PageHeader from '../components/layout/PageHeader.vue';

// Variables
const route = useRoute();
const router = useRouter();
const initialTab = ['FORECAST', 'BUDGETS', 'RECURRING', 'BILLS', 'RECONCILE'].includes(route.query.tab)
  ? route.query.tab : 'FORECAST';
const activeTab = ref(initialTab);
const horizonDays = ref(90);
const forecast = ref(null);
const recurring = ref([]);
const bills = ref([]);
const suggestions = ref([]);
const budgetStatus = ref(null);
const accounts = ref([]);
const categories = ref([]);
const people = ref([]);
const tags = ref([]);
const errorMessage = ref('');
const successMessage = ref('');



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

const {
  editingBudgetId, editingRecurringId, editingBillId, recurringForm, billForm, budgetForm,
    resetRecurringForm, submitRecurring, startEditRecurring, removeRecurring, generateBill,
    resetBillForm, submitBill, startEditBill, setBillStatus, removeBill,
    markForecastBillPaid, editForecastRecurring, editForecastBill, budgetTransactionsLink,
    confirmMatch, resetBudgetForm, submitBudget, startEditBudget, removeBudget
} = usePlanningForms({ activeTab, recurring, bills, budgetStatus, errorMessage, loadAll, showSuccess, showError, runBusy });

// Lifecycle
onMounted(loadAll);
onUnmounted(() => clearTimeout(successTimer));
</script>

<template>
  <div class="space-y-6">
    <PageHeader :parent-label="t('Avançado')" parent-to="/mais" :title="t('Planeamento')"
      :description="t('Subscrições e pagamentos recorrentes, faturas por pagar e previsão de tesouraria')" />

    <div class="flex flex-wrap gap-2" role="group" :aria-label="t('Secções do planeamento')">
      <UiButton variant="ghost"
        v-for="tab in tabs"
        :key="tab.id"
       
        :aria-pressed="activeTab === tab.id"
        class="min-h-[44px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors"
        :class="activeTab === tab.id
          ? 'bg-primary text-primary-ink'
          : 'bg-surface border border-line text-ink-2 hover:bg-surface-2'"
        @click="activeTab = tab.id; router.push({ query: { tab: tab.id } })"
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
