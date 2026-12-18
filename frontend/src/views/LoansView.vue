<script setup>
import { onMounted, reactive, ref } from 'vue';
import { loanService } from '../services/loanService.js';
import { formatCents, parseEurosToCents } from '../utils/formatters.js';
const loans = ref([]); const errorMessage = ref('');
const form = reactive({ name: '', principalEuros: '', ratePercent: '', termMonths: '', startDate: new Date().toISOString().slice(0, 10) });
async function load() { try { loans.value = await loanService.list(); } catch (e) { errorMessage.value = e.message; } }
async function addLoan() {
  const principal = parseEurosToCents(form.principalEuros);
  if (!principal || principal <= 0) { errorMessage.value = 'Capital inválido.'; return; }
  try {
    await loanService.create({ name: form.name.trim(), principal_cents: principal,
      annual_rate_percent: Number(String(form.ratePercent).replace(',', '.')) || 0,
      term_months: Number(form.termMonths), start_date: form.startDate });
    Object.assign(form, { name: '', principalEuros: '', ratePercent: '', termMonths: '' });
    await load();
  } catch (e) { errorMessage.value = e.message; }
}
async function payNext(loan) {
  try {
    await loanService.addPayment(loan.id, { amount_cents: loan.monthly_payment_cents, date: new Date().toISOString().slice(0, 10) });
    await load();
  } catch (e) { errorMessage.value = e.message; }
}
async function remove(loan) {
  if (!window.confirm(`Eliminar o crédito "${loan.name}"?`)) return;
  try { await loanService.delete(loan.id); await load(); } catch (e) { errorMessage.value = e.message; }
}
onMounted(load);
</script>
<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-bold text-ink">Empréstimos e créditos</h1>
      <p class="text-sm text-muted">Amortização com prestação constante, custo total e saldo em dívida.</p>
    </div>
    <div v-if="errorMessage" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-sm text-negative" role="alert">{{ errorMessage }}</div>
    <form class="rounded-xl border border-line bg-surface p-5 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end" @submit.prevent="addLoan">
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2 sm:col-span-2">Nome
        <input v-model="form.name" required type="text" placeholder="Ex.: Crédito automóvel" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">Capital (€)
        <input v-model="form.principalEuros" required type="text" inputmode="decimal" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">Taxa anual (%)
        <input v-model="form.ratePercent" required type="text" inputmode="decimal" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">Prazo (meses)
        <input v-model="form.termMonths" required type="number" min="1" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">Início
        <input v-model="form.startDate" required type="date" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <button type="submit" class="min-h-10 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink">Adicionar crédito</button>
    </form>
    <section v-for="loan in loans" :key="loan.id" class="rounded-xl border border-line bg-surface p-5 space-y-3" :aria-label="`Crédito ${loan.name}`">
      <div class="flex flex-wrap justify-between gap-3">
        <div>
          <h2 class="text-base font-semibold text-ink">{{ loan.name }}</h2>
          <p class="text-sm text-muted">Capital {{ formatCents(loan.principal_cents) }} · {{ loan.annual_rate_percent }}%/ano · {{ loan.term_months }} meses desde {{ loan.start_date }}</p>
          <p class="text-sm text-ink">Prestação {{ formatCents(loan.monthly_payment_cents) }}/mês · custo total {{ formatCents(loan.total_cost_cents) }} · juros {{ formatCents(loan.total_interest_cents) }} · em dívida {{ formatCents(loan.outstanding_cents) }} · pago {{ formatCents(loan.paid_cents) }} ({{ loan.payments_count }} pagamentos)</p>
        </div>
        <div class="flex gap-2">
          <button type="button" class="min-h-10 rounded-lg bg-inkbtn px-3 py-1 text-xs font-medium text-inkbtn-ink" @click="payNext(loan)">Registar prestação</button>
          <button type="button" class="min-h-10 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" @click="remove(loan)">Eliminar</button>
        </div>
      </div>
      <details>
        <summary class="min-h-10 cursor-pointer text-sm font-medium text-ink-2">Tabela de amortização</summary>
        <div class="overflow-x-auto mt-2">
          <table class="w-full text-sm">
            <caption class="sr-only">Amortização de {{ loan.name }}</caption>
            <thead><tr class="text-left text-xs text-muted">
              <th scope="col" class="py-1 pr-3">Mês</th><th scope="col" class="py-1 pr-3">Data</th>
              <th scope="col" class="py-1 pr-3 text-right">Prestação</th><th scope="col" class="py-1 pr-3 text-right">Juros</th>
              <th scope="col" class="py-1 pr-3 text-right">Capital</th><th scope="col" class="py-1 text-right">Saldo</th>
            </tr></thead>
            <tbody>
              <tr v-for="row in loan.schedule" :key="row.month" class="border-t border-line tabular-nums">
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
    <p v-if="loans.length === 0" class="text-sm text-muted">Sem créditos registados.</p>
  </div>
</template>
