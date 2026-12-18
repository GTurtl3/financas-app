<script setup>
// Imports
import { computed, onMounted, reactive, ref } from 'vue';
import { CalendarClock, Plus, Trash2, Pencil, Check, AlertTriangle } from 'lucide-vue-next';
import { planningService } from '../services/planningService.js';
import { accountService } from '../services/accountService.js';
import { categoryService } from '../services/categoryService.js';
import { personService } from '../services/personService.js';
import { tagService } from '../services/tagService.js';
import { formatCents, formatSignedCents, formatDatePt, parseEurosToCents, centsToEuroInput } from '../utils/formatters.js';

// Variables
const activeTab = ref('FORECAST');
const horizonDays = ref(90);
const forecast = ref(null);
const recurring = ref([]);
const bills = ref([]);
const suggestions = ref([]);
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

const periodicityLabel = {
  WEEKLY: 'Semanal', MONTHLY: 'Mensal', QUARTERLY: 'Trimestral', YEARLY: 'Anual'
};

const billStatusLabel = {
  PENDING: 'Pendente', PAID: 'Paga', CANCELLED: 'Cancelada', OVERDUE: 'Em atraso'
};

const tabs = [
  { id: 'FORECAST', label: 'Previsão' },
  { id: 'RECURRING', label: 'Recorrentes & Subscrições' },
  { id: 'BILLS', label: 'Faturas' },
  { id: 'RECONCILE', label: 'Reconciliação' }
];

const pendingBills = computed(() => bills.value.filter((b) => b.status === 'PENDING'));

// Helper Methods
function showSuccess(msg) {
  errorMessage.value = '';
  successMessage.value = msg;
  setTimeout(() => { successMessage.value = ''; }, 5000);
}

function showError(error) {
  successMessage.value = '';
  errorMessage.value = error.message || String(error);
}

function optionalId(value) {
  return value === '' ? null : Number(value);
}

async function loadAll() {
  try {
    const [fc, rec, bl, sug, acc, cat, ppl, tgs] = await Promise.all([
      planningService.getForecast(horizonDays.value),
      planningService.getRecurring(),
      planningService.getBills(),
      planningService.getReconcileSuggestions(),
      accountService.getAll(),
      categoryService.getAll(),
      personService.getAll(),
      tagService.getAll()
    ]);
    forecast.value = fc;
    recurring.value = rec;
    bills.value = bl;
    suggestions.value = sug;
    accounts.value = acc;
    categories.value = cat;
    people.value = ppl;
    tags.value = tgs;
  } catch (error) {
    showError(error);
  }
}

async function changeHorizon(days) {
  horizonDays.value = days;
  try {
    forecast.value = await planningService.getForecast(days);
  } catch (error) {
    showError(error);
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
      showSuccess('Pagamento recorrente atualizado.');
    } else {
      await planningService.createRecurring(payload);
      showSuccess('Pagamento recorrente criado.');
    }
    resetRecurringForm();
    await loadAll();
  } catch (error) {
    showError(error);
  }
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
  if (!window.confirm(`Eliminar o recorrente "${item.name}"?`)) return;
  try {
    await planningService.removeRecurring(item.id);
    await loadAll();
  } catch (error) {
    showError(error);
  }
}

async function generateBill(item) {
  try {
    await planningService.generateBill(item.id);
    showSuccess(`Fatura gerada para "${item.name}".`);
    await loadAll();
  } catch (error) {
    showError(error);
  }
}

function resetBillForm() {
  editingBillId.value = null;
  Object.assign(billForm, {
    name: '', amountEuros: '', due_date: '', account_id: '',
    category_id: '', tag_id: '', person_id: ''
  });
}

async function submitBill() {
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
      showSuccess('Fatura atualizada.');
    } else {
      await planningService.createBill(payload);
      showSuccess('Fatura criada.');
    }
    resetBillForm();
    await loadAll();
  } catch (error) {
    showError(error);
  }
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
  try {
    await planningService.updateBill(bill.id, { status });
    await loadAll();
  } catch (error) {
    showError(error);
  }
}

async function removeBill(bill) {
  if (!window.confirm(`Eliminar a fatura "${bill.name}"?`)) return;
  try {
    await planningService.removeBill(bill.id);
    await loadAll();
  } catch (error) {
    showError(error);
  }
}

async function confirmMatch(suggestion, match) {
  try {
    await planningService.confirmReconcile({
      kind: suggestion.expected.kind,
      id: suggestion.expected.id,
      transaction_id: match.transaction.id
    });
    showSuccess(`Reconciliado: "${suggestion.expected.name}".`);
    await loadAll();
  } catch (error) {
    showError(error);
  }
}

// Lifecycle
onMounted(loadAll);
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-bold text-ink">Planeamento</h1>
      <p class="text-sm text-muted">
        Subscrições e pagamentos recorrentes, faturas por pagar e previsão de tesouraria
      </p>
    </div>

    <div class="flex flex-wrap gap-2" role="group" aria-label="Secções do planeamento">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        :aria-pressed="activeTab === tab.id"
        class="min-h-[40px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors"
        :class="activeTab === tab.id
          ? 'bg-primary text-primary-ink'
          : 'bg-surface border border-line text-ink-2 hover:bg-surface-2'"
        @click="activeTab = tab.id"
      >
        {{ tab.label }}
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
    <section v-if="activeTab === 'FORECAST' && forecast" class="space-y-4">
      <div class="flex flex-wrap items-center gap-2" role="group" aria-label="Horizonte da previsão">
        <span class="text-xs font-medium text-muted">Horizonte:</span>
        <button
          v-for="days in [30, 90]"
          :key="days"
          type="button"
          :aria-pressed="horizonDays === days"
          class="min-h-[40px] rounded-lg px-3 text-xs font-semibold"
          :class="horizonDays === days
            ? 'bg-inkbtn text-inkbtn-ink'
            : 'bg-surface border border-line text-ink-2 hover:bg-surface-2'"
          @click="changeHorizon(days)"
        >
          {{ days }} dias
        </button>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div class="bg-surface rounded-xl border border-line p-4 shadow-sm">
          <p class="text-xs font-medium text-muted">Saldo atual</p>
          <p class="mt-1 text-xl font-bold text-ink tabular-nums">{{ formatCents(forecast.start_balance) }}</p>
        </div>
        <div class="bg-surface rounded-xl border border-line p-4 shadow-sm">
          <p class="text-xs font-medium text-muted">Saldo mínimo previsto</p>
          <p
            class="mt-1 text-xl font-bold tabular-nums"
            :class="forecast.min_balance < 0 ? 'text-negative' : 'text-ink'"
          >
            {{ formatCents(forecast.min_balance) }}
          </p>
          <p class="text-xs text-muted">em {{ formatDatePt(forecast.min_balance_date) }}</p>
        </div>
        <div class="bg-surface rounded-xl border border-line p-4 shadow-sm">
          <p class="text-xs font-medium text-muted">Saldo no fim do horizonte</p>
          <p class="mt-1 text-xl font-bold text-ink tabular-nums">{{ formatCents(forecast.end_balance) }}</p>
          <p class="text-xs text-muted">até {{ formatDatePt(forecast.to) }}</p>
        </div>
      </div>

      <div v-if="forecast.alerts.length" class="space-y-2">
        <div
          v-for="(alert, i) in forecast.alerts"
          :key="i"
          class="flex items-center gap-2 rounded-lg border border-warning-line bg-warning-soft p-3 text-sm text-warning-ink"
          role="alert"
        >
          <AlertTriangle class="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>{{ alert.name }}</strong> — {{ formatSignedCents(alert.amount) }}
            em {{ formatDatePt(alert.due_date) }}
            <template v-if="alert.type === 'OVERDUE'">(em atraso)</template>
            <template v-else-if="alert.type === 'DUE_SOON'">(vence em ≤7 dias)</template>
          </span>
        </div>
      </div>

      <div class="bg-surface rounded-xl border border-line shadow-sm overflow-hidden">
        <div class="px-5 py-4 border-b border-line flex items-center gap-2">
          <CalendarClock class="h-5 w-5 text-positive" aria-hidden="true" />
          <h2 class="text-base font-semibold text-ink">Próximos pagamentos e recebimentos</h2>
        </div>
        <p v-if="forecast.events.length === 0" class="p-6 text-sm text-muted text-center">
          Nada previsto neste horizonte. Adiciona recorrentes ou faturas nas outras secções.
        </p>
        <ul v-else class="divide-y divide-line">
          <li
            v-for="(event, i) in forecast.events"
            :key="i"
            class="px-4 sm:px-5 py-3 flex items-start justify-between gap-3"
          >
            <div class="min-w-0">
              <p class="text-sm font-medium text-ink truncate">
                {{ event.name }}
                <span v-if="event.overdue" class="ml-1 rounded-full bg-negative-soft px-2 py-0.5 text-xs font-semibold text-negative">
                  Em atraso
                </span>
              </p>
              <p class="text-xs text-muted">
                {{ formatDatePt(event.due_date) }}
                <template v-if="event.account_name"> · {{ event.account_name }}</template>
                <template v-if="event.category_name"> · {{ event.category_name }}</template>
                <template v-if="event.tag_name"> · #{{ event.tag_name }}</template>
                · {{ event.kind === 'bill' ? 'Fatura' : 'Recorrente' }}
              </p>
            </div>
            <div class="text-right shrink-0">
              <p
                class="text-sm font-semibold tabular-nums"
                :class="event.amount >= 0 ? 'text-positive' : 'text-ink'"
              >
                {{ formatSignedCents(event.amount) }}
              </p>
              <p class="text-xs text-muted tabular-nums">saldo {{ formatCents(event.projected_balance) }}</p>
            </div>
          </li>
        </ul>
      </div>
    </section>

    <!-- Recorrentes -->
    <section v-else-if="activeTab === 'RECURRING'" class="space-y-4">
      <form
        class="bg-surface-2 rounded-xl border border-line p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end"
        @submit.prevent="submitRecurring"
      >
        <div>
          <label for="rec-name" class="block text-xs font-medium text-ink-2 mb-1">Nome</label>
          <input id="rec-name" v-model="recurringForm.name" type="text" required placeholder="Ex.: Netflix, Renda, Salário" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
        </div>
        <div>
          <label for="rec-amount" class="block text-xs font-medium text-ink-2 mb-1">Valor (€, negativo = despesa)</label>
          <input id="rec-amount" v-model="recurringForm.amountEuros" type="text" inputmode="decimal" required placeholder="-12,99" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
        </div>
        <div>
          <label for="rec-periodicity" class="block text-xs font-medium text-ink-2 mb-1">Periodicidade</label>
          <select id="rec-periodicity" v-model="recurringForm.periodicity" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
            <option value="WEEKLY">Semanal</option>
            <option value="MONTHLY">Mensal</option>
            <option value="QUARTERLY">Trimestral</option>
            <option value="YEARLY">Anual</option>
          </select>
        </div>
        <div>
          <label for="rec-next" class="block text-xs font-medium text-ink-2 mb-1">Próxima data</label>
          <input id="rec-next" v-model="recurringForm.next_due_date" type="date" required class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
        </div>
        <div>
          <label for="rec-account" class="block text-xs font-medium text-ink-2 mb-1">Conta</label>
          <select id="rec-account" v-model="recurringForm.account_id" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
            <option value="">(Qualquer)</option>
            <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
          </select>
        </div>
        <div>
          <label for="rec-category" class="block text-xs font-medium text-ink-2 mb-1">Categoria</label>
          <select id="rec-category" v-model="recurringForm.category_id" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
            <option value="">(Nenhuma)</option>
            <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
          </select>
        </div>
        <div>
          <label for="rec-tag" class="block text-xs font-medium text-ink-2 mb-1">Tag</label>
          <select id="rec-tag" v-model="recurringForm.tag_id" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
            <option value="">(Nenhuma)</option>
            <option v-for="tag in tags" :key="tag.id" :value="tag.id">#{{ tag.name }}</option>
          </select>
        </div>
        <div>
          <label for="rec-person" class="block text-xs font-medium text-ink-2 mb-1">Perfil</label>
          <select id="rec-person" v-model="recurringForm.person_id" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
            <option value="">(Nenhum)</option>
            <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>
        <div class="sm:col-span-2">
          <label for="rec-keywords" class="block text-xs font-medium text-ink-2 mb-1">Palavras-chave p/ reconciliação (separadas por vírgula)</label>
          <input id="rec-keywords" v-model="recurringForm.match_keywords" type="text" placeholder="Ex.: NETFLIX, NETFLIX.COM" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
        </div>
        <label class="inline-flex min-h-[44px] items-center gap-2 text-xs font-medium text-ink-2 cursor-pointer">
          <input v-model="recurringForm.is_active" type="checkbox" class="rounded border-line-strong" />
          Ativo
        </label>
        <div class="flex gap-2">
          <button type="submit" class="flex-1 min-h-[44px] rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover">
            {{ editingRecurringId ? 'Atualizar' : 'Adicionar' }}
          </button>
          <button v-if="editingRecurringId" type="button" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 text-xs text-ink-2" @click="resetRecurringForm">
            Cancelar
          </button>
        </div>
      </form>

      <div class="bg-surface rounded-xl border border-line shadow-sm overflow-hidden">
        <p v-if="recurring.length === 0" class="p-6 text-sm text-muted text-center">
          Sem pagamentos recorrentes. Adiciona subscrições, renda, salário…
        </p>
        <ul v-else class="divide-y divide-line">
          <li v-for="item in recurring" :key="item.id" class="px-4 sm:px-5 py-3 flex items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="text-sm font-medium text-ink truncate">
                {{ item.name }}
                <span v-if="!item.is_active" class="ml-1 rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-muted">Inativo</span>
              </p>
              <p class="text-xs text-muted">
                {{ periodicityLabel[item.periodicity] }} · próxima {{ formatDatePt(item.next_due_date) }}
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
              <button type="button" class="min-h-[40px] rounded-lg border border-line-strong px-2.5 text-xs text-ink-2 hover:bg-surface-2" @click="generateBill(item)">
                Gerar fatura
              </button>
              <button type="button" :aria-label="`Editar ${item.name}`" class="min-w-[40px] min-h-[40px] flex items-center justify-center text-muted hover:text-ink" @click="startEditRecurring(item)">
                <Pencil class="w-4 h-4" aria-hidden="true" />
              </button>
              <button type="button" :aria-label="`Eliminar ${item.name}`" class="min-w-[40px] min-h-[40px] flex items-center justify-center text-muted hover:text-negative" @click="removeRecurring(item)">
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
          <label for="bill-name" class="block text-xs font-medium text-ink-2 mb-1">Nome</label>
          <input id="bill-name" v-model="billForm.name" type="text" required placeholder="Ex.: Eletricidade, IMI" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
        </div>
        <div>
          <label for="bill-amount" class="block text-xs font-medium text-ink-2 mb-1">Valor (€, negativo = a pagar)</label>
          <input id="bill-amount" v-model="billForm.amountEuros" type="text" inputmode="decimal" required placeholder="-45,00" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
        </div>
        <div>
          <label for="bill-due" class="block text-xs font-medium text-ink-2 mb-1">Prazo</label>
          <input id="bill-due" v-model="billForm.due_date" type="date" required class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
        </div>
        <div>
          <label for="bill-account" class="block text-xs font-medium text-ink-2 mb-1">Conta</label>
          <select id="bill-account" v-model="billForm.account_id" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
            <option value="">(Qualquer)</option>
            <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
          </select>
        </div>
        <div>
          <label for="bill-category" class="block text-xs font-medium text-ink-2 mb-1">Categoria</label>
          <select id="bill-category" v-model="billForm.category_id" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
            <option value="">(Nenhuma)</option>
            <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
          </select>
        </div>
        <div>
          <label for="bill-tag" class="block text-xs font-medium text-ink-2 mb-1">Tag</label>
          <select id="bill-tag" v-model="billForm.tag_id" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
            <option value="">(Nenhuma)</option>
            <option v-for="tag in tags" :key="tag.id" :value="tag.id">#{{ tag.name }}</option>
          </select>
        </div>
        <div>
          <label for="bill-person" class="block text-xs font-medium text-ink-2 mb-1">Perfil</label>
          <select id="bill-person" v-model="billForm.person_id" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
            <option value="">(Nenhum)</option>
            <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>
        <div class="flex gap-2">
          <button type="submit" class="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover">
            <Plus class="w-4 h-4" aria-hidden="true" /> {{ editingBillId ? 'Atualizar' : 'Adicionar fatura' }}
          </button>
          <button v-if="editingBillId" type="button" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 text-xs text-ink-2" @click="resetBillForm">
            Cancelar
          </button>
        </div>
      </form>

      <div class="bg-surface rounded-xl border border-line shadow-sm overflow-hidden">
        <p v-if="bills.length === 0" class="p-6 text-sm text-muted text-center">Sem faturas registadas.</p>
        <ul v-else class="divide-y divide-line">
          <li v-for="bill in bills" :key="bill.id" class="px-4 sm:px-5 py-3 flex items-start justify-between gap-3">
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
                Prazo {{ formatDatePt(bill.due_date) }}
                <template v-if="bill.account_name"> · {{ bill.account_name }}</template>
                <template v-if="bill.recurring_name"> · de {{ bill.recurring_name }}</template>
              </p>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <span class="mr-2 text-sm font-semibold tabular-nums" :class="bill.amount >= 0 ? 'text-positive' : 'text-ink'">
                {{ formatSignedCents(bill.amount) }}
              </span>
              <button
                v-if="bill.status === 'PENDING'"
                type="button"
                class="min-h-[40px] inline-flex items-center gap-1 rounded-lg bg-positive-soft px-2.5 text-xs font-semibold text-positive-strong hover:bg-positive-soft"
                @click="setBillStatus(bill, 'PAID')"
              >
                <Check class="w-4 h-4" aria-hidden="true" /> Paga
              </button>
              <button type="button" :aria-label="`Editar fatura ${bill.name}`" class="min-w-[40px] min-h-[40px] flex items-center justify-center text-muted hover:text-ink" @click="startEditBill(bill)">
                <Pencil class="w-4 h-4" aria-hidden="true" />
              </button>
              <button type="button" :aria-label="`Eliminar fatura ${bill.name}`" class="min-w-[40px] min-h-[40px] flex items-center justify-center text-muted hover:text-negative" @click="removeBill(bill)">
                <Trash2 class="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </li>
        </ul>
      </div>
    </section>

    <!-- Reconciliação -->
    <section v-else class="space-y-4">
      <p class="text-sm text-muted">
        Matches prováveis entre faturas/recorrentes e movimentos importados
        (valor ±1%, ±5 dias, descrição). Nada é aplicado sem confirmares.
      </p>
      <p v-if="suggestions.length === 0" class="bg-surface rounded-xl border border-line p-6 text-sm text-muted text-center">
        Sem sugestões de reconciliação de momento.
      </p>
      <div
        v-for="(suggestion, i) in suggestions"
        :key="i"
        class="bg-surface rounded-xl border border-line p-4 shadow-sm space-y-3"
      >
        <p class="text-sm font-semibold text-ink">
          {{ suggestion.expected.name }}
          <span class="font-normal text-muted">
            — {{ formatSignedCents(suggestion.expected.amount) }} · {{ formatDatePt(suggestion.expected.due_date) }}
            · {{ suggestion.expected.kind === 'bill' ? 'Fatura' : 'Recorrente' }}
          </span>
          <span v-if="suggestion.ambiguous" class="ml-1 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning-ink">
            Ambíguo — confirma o certo
          </span>
        </p>
        <ul class="space-y-2">
          <li
            v-for="match in suggestion.matches"
            :key="match.transaction.id"
            class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2"
          >
            <span class="text-sm text-ink-2">
              {{ match.transaction.description }}
              <span class="text-muted">
                · {{ formatDatePt(match.transaction.date) }} · {{ formatSignedCents(match.transaction.amount) }}
                · confiança {{ match.score }}
              </span>
            </span>
            <button
              type="button"
              class="min-h-[40px] rounded-lg bg-primary px-3 text-xs font-semibold text-primary-ink hover:bg-primary-hover"
              @click="confirmMatch(suggestion, match)"
            >
              Confirmar match
            </button>
          </li>
        </ul>
      </div>
    </section>
  </div>
</template>
