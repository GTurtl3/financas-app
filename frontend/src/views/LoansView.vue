<script setup>
import { useI18n } from '../i18n/index.js';
import { localTodayISO } from '../utils/localDate.js';
const { t } = useI18n();
import { onMounted, reactive, ref } from 'vue';
import { loanService } from '../services/loanService.js';
import { formatCents, formatDatePt, parseEurosToCents, centsToEuroInput } from '../utils/formatters.js';
const loans = ref([]); const errorMessage = ref('');
const { sortKey, sortDir, toggleSort, sortRows: sortSchedule } = useSortable({
  key: 'loans-schedule',
  columns: {
    month: {}, date: {},
    payment_cents: { defaultDir: 'desc' }, interest_cents: { defaultDir: 'desc' },
    principal_cents: { defaultDir: 'desc' }, balance_cents: { defaultDir: 'desc' }
  },
  defaultSort: { key: 'month', dir: 'asc' }
});
const form = reactive({ name: '', principalEuros: '', ratePercent: '', termMonths: '', startDate: localTodayISO() });
const editingLoanId = ref(null);
const formOpen = ref(false);
async function load() { try { loans.value = await loanService.list(); } catch (e) { errorMessage.value = e.message; } }
function resetForm() {
  editingLoanId.value = null;
  Object.assign(form, { name: '', principalEuros: '', ratePercent: '', termMonths: '', startDate: localTodayISO() });
}
function startEditLoan(loan) {
  editingLoanId.value = loan.id;
  Object.assign(form, {
    name: loan.name, principalEuros: centsToEuroInput(loan.principal_cents),
    ratePercent: String(loan.annual_rate_percent), termMonths: loan.term_months,
    startDate: loan.start_date
  });
  formOpen.value = true;
}
async function addLoan() {
  const principal = parseEurosToCents(form.principalEuros);
  if (!principal || principal <= 0) { errorMessage.value = t('Capital inválido.'); return; }
  try {
    const payload = { name: form.name.trim(), principal_cents: principal,
      annual_rate_percent: Number(String(form.ratePercent).replace(',', '.')) || 0,
      term_months: Number(form.termMonths), start_date: form.startDate };
    if (editingLoanId.value) await loanService.update(editingLoanId.value, payload);
    else await loanService.create(payload);
    resetForm();
    await load();
  } catch (e) { errorMessage.value = e.message; }
}
async function payNext(loan) {
  try {
    await loanService.addPayment(loan.id, { amount_cents: loan.monthly_payment_cents, date: localTodayISO() });
    await load();
  } catch (e) { errorMessage.value = e.message; }
}
async function remove(loan) {
  if (!window.confirm(t('Eliminar o crédito "{0}"?', [loan.name]))) return;
  try { await loanService.delete(loan.id); await load(); } catch (e) { errorMessage.value = e.message; }
}
onMounted(load);
import PageHeader from '../components/layout/PageHeader.vue';
import SortableTh from '../components/SortableTh.vue';
import { useSortable } from '../composables/useSortable.js';
import ErrorSummary from '../components/layout/ErrorSummary.vue';
</script>
<template>
  <div class="space-y-6">
    <PageHeader :title="t('Empréstimos e créditos')" :description="t('Amortização com prestação constante, custo total e saldo em dívida.')" />
    <ErrorSummary :message="errorMessage" />
    <details class="rounded-xl border border-line bg-surface px-5 py-2" :open="formOpen" @toggle="formOpen = $event.target.open">
      <summary class="cursor-pointer py-2 font-semibold text-ink">{{ editingLoanId ? t('Editar crédito') : t('Adicionar crédito') }}</summary>
      <form class="grid pb-4 pt-2 grid-cols-1 sm:grid-cols-6 gap-3 items-end" @submit.prevent="addLoan">
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2 sm:col-span-2">{{ t('Nome') }} <input v-model="form.name" required type="text" :placeholder="t('Ex.: Crédito automóvel')" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Capital (€)') }} <input v-model="form.principalEuros" required type="text" inputmode="decimal" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Taxa anual (%)') }} <input v-model="form.ratePercent" required type="text" inputmode="decimal" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Prazo (meses)') }} <input v-model="form.termMonths" required type="number" min="1" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Início') }} <input v-model="form.startDate" required type="date" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <span class="flex gap-2">
        <button type="submit" class="min-h-10 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink">{{ editingLoanId ? t('Guardar alterações') : t('Adicionar crédito') }}</button>
        <button v-if="editingLoanId" type="button" class="min-h-10 rounded-lg border border-line-strong px-3 py-2 text-sm text-ink-2" @click="resetForm">{{ t('Cancelar') }}</button>
      </span>
    </form>
    </details>
    <section v-for="loan in loans" :key="loan.id" class="rounded-xl border border-line bg-surface p-5 space-y-3" :aria-label="t('Crédito {0}', [loan.name])">
      <div class="flex flex-wrap justify-between gap-3">
        <div>
          <h2 class="text-base font-semibold text-ink">{{ loan.name }}</h2>
          <p class="text-sm text-muted">{{ t('Capital') }} {{ formatCents(loan.principal_cents) }} · {{ loan.annual_rate_percent }}{{ t('%/ano ·') }} {{ loan.term_months }} {{ t('meses desde') }} {{ formatDatePt(loan.start_date) }}</p>
          <p class="text-sm text-ink">{{ t('Prestação') }} {{ formatCents(loan.monthly_payment_cents) }}{{ t('/mês · custo total no prazo') }} {{ formatCents(loan.total_cost_cents) }} {{ t('· juros no prazo') }} {{ formatCents(loan.total_interest_cents) }} {{ t('· em dívida hoje') }} {{ formatCents(loan.outstanding_cents) }} {{ t('· pago até hoje') }} {{ formatCents(loan.paid_cents) }} ({{ loan.payments_count }} {{ t('pagamentos)') }}</p>
        </div>
        <div class="flex gap-2">
          <button type="button" class="min-h-10 rounded-lg bg-inkbtn px-3 py-1 text-xs font-medium text-inkbtn-ink" :aria-label="t('Registar prestação de {0} ({1})', [loan.name, formatCents(loan.monthly_payment_cents)])" @click="payNext(loan)">{{ t('Registar prestação') }}</button>
          <button type="button" class="min-h-10 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" :aria-label="t('Editar crédito {0}', [loan.name])" @click="startEditLoan(loan)">{{ t('Editar') }}</button>
          <button type="button" class="min-h-10 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" :aria-label="t('Eliminar crédito {0}', [loan.name])" @click="remove(loan)">{{ t('Eliminar') }}</button>
        </div>
      </div>
      <details>
        <summary class="min-h-10 cursor-pointer text-sm font-medium text-ink-2">{{ t('Tabela de amortização') }}</summary>
        <div class="overflow-x-auto mt-2">
          <table class="w-full text-sm">
            <caption class="sr-only">{{ t('Amortização de') }} {{ loan.name }}</caption>
            <thead><tr class="text-left text-xs text-muted">
              <SortableTh class="py-1 pr-3" column="month" :label="t('Mês')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /><SortableTh class="py-1 pr-3" column="date" :label="t('Data')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="py-1 pr-3" column="payment_cents" align="right" :label="t('Prestação')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /><SortableTh class="py-1 pr-3" column="interest_cents" align="right" :label="t('Juros')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="py-1 pr-3" column="principal_cents" align="right" :label="t('Capital')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /><SortableTh class="py-1" column="balance_cents" align="right" :label="t('Saldo')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
            </tr></thead>
            <tbody>
              <tr v-for="row in sortSchedule(loan.schedule)" :key="row.month" class="border-t border-line tabular-nums">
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
