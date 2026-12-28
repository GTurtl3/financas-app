<script setup>
import { useI18n } from '../i18n/index.js';
import { localTodayISO } from '../utils/localDate.js';
const { t } = useI18n();
import { onMounted, reactive, ref } from 'vue';
import { loanService } from '../services/loanService.js';
import { formatCents, formatDatePt, formatLocaleNumber, parseEurosToCents, parseLocaleDecimal, centsToEuroInput } from '../utils/formatters.js';
import { useActionBusy } from '../composables/useActionBusy.js';
import { useListControls } from '../composables/useListControls.js';
const loans = ref([]); const errorMessage = ref('');
const { isBusy, run: runBusy } = useActionBusy();
const loanSortOptions = [
  { value: 'name', label: 'Nome', get: (l) => l.name },
  { value: 'outstanding', label: 'Em dívida hoje', get: (l) => l.outstanding_cents },
  { value: 'payment', label: 'Prestação', get: (l) => l.monthly_payment_cents },
  { value: 'rate', label: 'Taxa anual (%)', get: (l) => l.annual_rate_percent }
];
const { query: loanQuery, sortValue: loanSort, sortDir: loanSortDir, page: loanPage, visibleRows: visibleLoans, totalFiltered: loanTotal, totalPages: loanPages, toggleSortDir: toggleLoanSortDir } =
  useListControls(loans, { searchText: (l) => l.name, sortOptions: loanSortOptions, pageSize: 10 });
// Ordenação da amortização independente por crédito.
const scheduleSort = reactive({});
function scheduleState(loan) {
  if (!scheduleSort[loan.id]) scheduleSort[loan.id] = { key: 'month', dir: 'asc' };
  return scheduleSort[loan.id];
}
function toggleScheduleSort(loan, column) {
  const state = scheduleState(loan);
  if (state.key === column) state.dir = state.dir === 'asc' ? 'desc' : 'asc';
  else { state.key = column; state.dir = column === 'month' || column === 'date' ? 'asc' : 'desc'; }
}
function sortedSchedule(loan) {
  const state = scheduleState(loan);
  const factor = state.dir === 'asc' ? 1 : -1;
  return [...(loan.schedule || [])].sort((a, b) => {
    const av = a[state.key]; const bv = b[state.key];
    const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
    return cmp * factor;
  });
}
const form = reactive({ name: '', principalEuros: '', ratePercent: '', termMonths: '', startDate: localTodayISO() });
const editingLoanId = ref(null);
const formOpen = ref(false);
async function load() { errorMessage.value = ''; try { loans.value = await loanService.list(); } catch (e) { errorMessage.value = e.message; } }
function resetForm() {
  editingLoanId.value = null;
  Object.assign(form, { name: '', principalEuros: '', ratePercent: '', termMonths: '', startDate: localTodayISO() });
}
function startEditLoan(loan) {
  editingLoanId.value = loan.id;
  Object.assign(form, {
    name: loan.name, principalEuros: centsToEuroInput(loan.principal_cents),
    ratePercent: formatLocaleNumber(loan.annual_rate_percent, 4), termMonths: loan.term_months,
    startDate: loan.start_date
  });
  formOpen.value = true;
}
async function addLoan() {
  errorMessage.value = '';
  const principal = parseEurosToCents(form.principalEuros);
  if (!principal || principal <= 0) { errorMessage.value = t('Capital inválido.'); return; }
  const rate = parseLocaleDecimal(form.ratePercent);
  if (rate === null || rate < 0) { errorMessage.value = t('Taxa anual inválida. Usa um número como 3,5 (não fica 0% em silêncio).'); return; }
  const term = Number(form.termMonths);
  if (!Number.isInteger(term) || term < 1) { errorMessage.value = t('Prazo inválido (meses inteiros, mínimo 1).'); return; }
  await runBusy('loan-save', async () => {
    try {
      const payload = { name: form.name.trim(), principal_cents: principal,
        annual_rate_percent: rate, term_months: term, start_date: form.startDate };
      if (editingLoanId.value) await loanService.update(editingLoanId.value, payload);
      else await loanService.create(payload);
      resetForm();
      await load();
    } catch (e) { errorMessage.value = e.message; }
  });
}
async function payNext(loan) {
  // Confirmação + busy: duplo clique não duplica a prestação.
  if (!window.confirm(t('Registar prestação de {0} para "{1}" hoje?', [formatCents(loan.monthly_payment_cents), loan.name]))) return;
  errorMessage.value = '';
  await runBusy(`pay:${loan.id}`, async () => {
    try {
      await loanService.addPayment(loan.id, { amount_cents: loan.monthly_payment_cents, date: localTodayISO() });
      await load();
    } catch (e) { errorMessage.value = e.message; }
  });
}
async function remove(loan) {
  if (!window.confirm(t('Eliminar o crédito "{0}"?', [loan.name]))) return;
  errorMessage.value = '';
  await runBusy(`loan-delete:${loan.id}`, async () => {
    try {
      await loanService.delete(loan.id);
      if (editingLoanId.value === loan.id) resetForm();
      await load();
    } catch (e) { errorMessage.value = e.message; }
  });
}
onMounted(load);
import PageHeader from '../components/layout/PageHeader.vue';
import SortableTh from '../components/SortableTh.vue';
import { useSortable } from '../composables/useSortable.js';
import ErrorSummary from '../components/layout/ErrorSummary.vue';
import ListControls from '../components/layout/ListControls.vue';
</script>
<template>
  <div class="space-y-6">
    <PageHeader :parent-label="t('Mais')" parent-to="/mais" :title="t('Empréstimos e créditos')" :description="t('Amortização com prestação constante, custo total e saldo em dívida.')" />
    <ErrorSummary :message="errorMessage" />
    <details class="rounded-xl border border-line bg-surface px-5 py-2" :open="formOpen" @toggle="formOpen = $event.target.open">
      <summary class="cursor-pointer py-2 font-semibold text-ink">{{ editingLoanId ? t('Editar crédito') : t('Adicionar crédito') }}</summary>
      <form class="grid pb-4 pt-2 grid-cols-1 sm:grid-cols-6 gap-3 items-end" @submit.prevent="addLoan">
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2 sm:col-span-2">{{ t('Nome') }} <input v-model="form.name" required type="text" :placeholder="t('Ex.: Crédito automóvel')" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Capital (€)') }} <input v-model="form.principalEuros" required type="text" inputmode="decimal" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Taxa anual (%)') }} <input v-model="form.ratePercent" required type="text" inputmode="decimal" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Prazo (meses)') }} <input v-model="form.termMonths" required type="number" min="1" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Início') }} <input v-model="form.startDate" required type="date" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <span class="flex gap-2">
        <button type="submit" :disabled="isBusy('loan-save')" class="min-h-11 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink">{{ isBusy('loan-save') ? t('A guardar…') : editingLoanId ? t('Guardar alterações') : t('Adicionar crédito') }}</button>
        <button v-if="editingLoanId" type="button" class="min-h-11 rounded-lg border border-line-strong px-3 py-2 text-sm text-ink-2" @click="resetForm">{{ t('Cancelar') }}</button>
      </span>
    </form>
    </details>
    <ListControls
      v-if="loans.length"
      v-model:query="loanQuery" v-model:sort-value="loanSort" v-model:page="loanPage"
      :sort-dir="loanSortDir" :sort-options="loanSortOptions" :total="loanTotal" :total-pages="loanPages"
      :search-label="t('Pesquisar créditos')" @toggle-sort-dir="toggleLoanSortDir"
    />
    <section v-for="loan in visibleLoans" :key="loan.id" class="rounded-xl border border-line bg-surface p-5 space-y-3" :aria-label="t('Crédito {0}', [loan.name])">
      <div class="flex flex-wrap justify-between gap-3">
        <div>
          <h2 class="text-base font-semibold text-ink">{{ loan.name }}</h2>
          <p class="text-sm text-muted">{{ t('Capital') }} {{ formatCents(loan.principal_cents) }} · {{ formatLocaleNumber(loan.annual_rate_percent, 2) }}{{ t('%/ano ·') }} {{ loan.term_months }} {{ t('meses desde') }} {{ formatDatePt(loan.start_date) }}</p>
          <p class="text-sm text-ink">{{ t('Prestação') }} {{ formatCents(loan.monthly_payment_cents) }}{{ t('/mês · custo total no prazo') }} {{ formatCents(loan.total_cost_cents) }} {{ t('· juros no prazo') }} {{ formatCents(loan.total_interest_cents) }} {{ t('· em dívida hoje') }} {{ formatCents(loan.outstanding_cents) }} {{ t('· pago até hoje') }} {{ formatCents(loan.paid_cents) }} ({{ loan.payments_count }} {{ t('pagamentos)') }}</p>
        </div>
        <div class="flex gap-2">
          <button type="button" :disabled="isBusy(`pay:${loan.id}`)" class="min-h-11 rounded-lg bg-inkbtn px-3 py-1 text-xs font-medium text-inkbtn-ink" :aria-label="t('Registar prestação de {0} ({1})', [loan.name, formatCents(loan.monthly_payment_cents)])" @click="payNext(loan)">{{ isBusy(`pay:${loan.id}`) ? t('A registar…') : t('Registar prestação') }}</button>
          <button type="button" class="min-h-11 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" :aria-label="t('Editar crédito {0}', [loan.name])" @click="startEditLoan(loan)">{{ t('Editar') }}</button>
          <button type="button" :disabled="isBusy(`loan-delete:${loan.id}`)" class="min-h-11 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" :aria-label="t('Eliminar crédito {0}', [loan.name])" @click="remove(loan)">{{ t('Eliminar') }}</button>
        </div>
      </div>
      <details>
        <summary class="min-h-11 cursor-pointer text-sm font-medium text-ink-2">{{ t('Tabela de amortização') }}</summary>
        <div class="overflow-x-auto mt-2">
          <table class="w-full text-sm">
            <caption class="sr-only">{{ t('Amortização de') }} {{ loan.name }}</caption>
            <thead><tr class="text-left text-xs text-muted">
              <SortableTh class="py-1 pr-3" column="month" :label="t('Mês')" :active-key="scheduleState(loan).key" :direction="scheduleState(loan).dir" @sort="toggleScheduleSort(loan, $event)" /><SortableTh class="py-1 pr-3" column="date" :label="t('Data')" :active-key="scheduleState(loan).key" :direction="scheduleState(loan).dir" @sort="toggleScheduleSort(loan, $event)" />
              <SortableTh class="py-1 pr-3" column="payment_cents" align="right" :label="t('Prestação')" :active-key="scheduleState(loan).key" :direction="scheduleState(loan).dir" @sort="toggleScheduleSort(loan, $event)" /><SortableTh class="py-1 pr-3" column="interest_cents" align="right" :label="t('Juros')" :active-key="scheduleState(loan).key" :direction="scheduleState(loan).dir" @sort="toggleScheduleSort(loan, $event)" />
              <SortableTh class="py-1 pr-3" column="principal_cents" align="right" :label="t('Capital')" :active-key="scheduleState(loan).key" :direction="scheduleState(loan).dir" @sort="toggleScheduleSort(loan, $event)" /><SortableTh class="py-1" column="balance_cents" align="right" :label="t('Saldo')" :active-key="scheduleState(loan).key" :direction="scheduleState(loan).dir" @sort="toggleScheduleSort(loan, $event)" />
            </tr></thead>
            <tbody>
              <tr v-for="row in sortedSchedule(loan)" :key="row.month" class="border-t border-line tabular-nums">
                <td class="py-1 pr-3">{{ row.month }}</td><td class="py-1 pr-3">{{ row.date }}</td>
                <td class="py-1 pr-3 text-right">{{ formatCents(row.payment_cents) }}</td>
                <td class="py-1 pr-3 text-right">{{ formatCents(row.interest_cents) }}</td>
                <td class="py-1 pr-3 text-right">{{ formatCents(row.principal_cents) }}</td>
                <td class="py-1 text-right">{{ formatCents(row.balance_cents) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </section>
    <p v-if="loans.length === 0" class="text-sm text-muted">{{ t('Sem créditos registados.') }}</p>
  </div>
</template>
