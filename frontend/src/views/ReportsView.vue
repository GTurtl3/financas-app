<script setup>
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { onMounted, reactive, ref } from 'vue';
import { reportService } from '../services/reportService.js';
import { formatCents, formatSignedCents, parseEurosToCents } from '../utils/formatters.js';
const now = new Date();
const year = ref(now.getFullYear());
const month = ref(now.getMonth() + 1);
const report = ref(null);
const irs = ref(null);
const subscriptions = ref(null);
const errorMessage = ref('');
const sim = reactive({ initialEuros: '1000', monthlyEuros: '100', ratePercent: '5', years: '10' });
const simResult = ref(null);
const { sortKey, sortDir, toggleSort, sortedRows: sortedCategories } = useSortable({
  key: 'reports-categories',
  rows: () => report.value?.by_category ?? [],
  columns: { category: {}, type: {}, total_cents: { defaultDir: 'desc' } },
  defaultSort: { key: 'category', dir: 'asc' }
});
async function loadMonthly() {
  try { report.value = await reportService.monthly(year.value, month.value); }
  catch (e) { errorMessage.value = e.message; }
}
async function loadAnnual() {
  try {
    report.value = await reportService.annual(year.value);
    irs.value = await reportService.irs(year.value);
  } catch (e) { errorMessage.value = e.message; }
}
async function runSimulation() {
  try {
    simResult.value = await reportService.compound({
      initial_cents: parseEurosToCents(sim.initialEuros) || 0,
      monthly_cents: parseEurosToCents(sim.monthlyEuros) || 0,
      annual_rate_percent: Number(String(sim.ratePercent).replace(',', '.')) || 0,
      years: Number(sim.years) || 1
    });
  } catch (e) { errorMessage.value = e.message; }
}
onMounted(async () => {
  await loadMonthly();
  subscriptions.value = await reportService.subscriptionsCost().catch(() => null);
  await runSimulation();
});
import PageHeader from '../components/layout/PageHeader.vue';
import SortableTh from '../components/SortableTh.vue';
import { useSortable } from '../composables/useSortable.js';
import ErrorSummary from '../components/layout/ErrorSummary.vue';
</script>
<template>
  <div class="space-y-6">
    <PageHeader :title="t('Relatórios e simuladores')" :description="t('Relatório mensal/anual, export CSV, resumo tipo IRS e simulações locais.')" />
    <ErrorSummary :message="errorMessage" />
    <section class="rounded-xl border border-line bg-surface p-5 space-y-4" aria-labelledby="relatorio-title">
      <div class="flex flex-wrap gap-3 items-end">
        <h2 id="relatorio-title" class="text-base font-semibold text-ink mr-auto">{{ t('Relatório') }}</h2>
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Ano') }} <input v-model.number="year" type="number" class="min-h-10 w-24 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Mês') }} <input v-model.number="month" type="number" min="1" max="12" class="min-h-10 w-20 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
        <button type="button" class="min-h-10 rounded-lg bg-inkbtn px-4 py-2 text-sm font-medium text-inkbtn-ink" @click="loadMonthly">{{ t('Mensal') }}</button>
        <button type="button" class="min-h-10 rounded-lg border border-line-strong px-4 py-2 text-sm font-medium text-ink-2" @click="loadAnnual">{{ t('Anual + IRS') }}</button>
        <a :href="reportService.exportCsvUrl(year, month)" download class="inline-flex min-h-10 items-center rounded-lg border border-line-strong px-4 py-2 text-sm font-medium text-ink-2">{{ t('Exportar CSV') }}</a>
      </div>
      <div v-if="report" class="space-y-3">
        <p class="text-sm text-ink">
          <strong>{{ report.period }}</strong> {{ t('· receitas') }} {{ formatCents(report.income_cents) }} {{ t('· despesas') }} {{ formatCents(report.expenses_cents) }} {{ t('· saldo') }} {{ formatSignedCents(report.net_cents) }} {{ t('· taxa de poupança') }} {{ report.savings_rate_percent }}% · {{ t('{0} movimentos', [report.transactions_count]) }}
        </p>
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <caption class="sr-only">{{ t('Totais por categoria') }}</caption>
            <thead><tr class="text-left text-xs text-muted"><SortableTh class="py-1 pr-3" column="category" :label="t('Categoria')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /><SortableTh class="py-1 pr-3" column="type" :label="t('Tipo')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /><SortableTh class="py-1" column="total_cents" align="right" :label="t('Total')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></tr></thead>
            <tbody>
              <tr v-for="(row, idx) in sortedCategories" :key="idx" class="border-t border-line">
                <td class="py-1 pr-3 text-ink">{{ row.category }}</td>
                <td class="py-1 pr-3 text-muted">{{ row.type }}</td>
                <td class="py-1 text-right tabular-nums text-ink">{{ formatSignedCents(row.total_cents) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="report.top_expenses.length" class="text-sm text-muted">
{{ t('Top despesas:') }} {{ report.top_expenses.map((t) => `${t.description} (${formatCents(t.total_cents)})`).join(' · ') }}
        </p>
      </div>
      <div v-if="irs" class="rounded-lg bg-surface-2 border border-line p-3 text-sm text-ink-2" role="status">
{{ t('Resumo IRS') }} {{ irs.year }}{{ t(': receitas') }} {{ formatCents(irs.income_cents) }} {{ t('· despesas') }} {{ formatCents(irs.expenses_cents) }} {{ t('· dividendos') }} {{ formatCents(irs.dividends_cents) }}.
        <span class="text-muted">{{ irs.disclaimer }}</span>
      </div>
    </section>
    <section class="rounded-xl border border-line bg-surface p-5 space-y-4" aria-labelledby="sim-title">
      <h2 id="sim-title" class="text-base font-semibold text-ink">{{ t('Simulador juros compostos / poupança mensal') }}</h2>
      <form class="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end" @submit.prevent="runSimulation">
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Inicial (€)') }} <input v-model="sim.initialEuros" type="text" inputmode="decimal" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Poupança/mês (€)') }} <input v-model="sim.monthlyEuros" type="text" inputmode="decimal" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Taxa anual (%)') }} <input v-model="sim.ratePercent" type="text" inputmode="decimal" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Anos') }} <input v-model="sim.years" type="number" min="1" max="60" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
        <button type="submit" class="min-h-10 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink">{{ t('Simular') }}</button>
      </form>
      <p v-if="simResult" class="text-sm text-ink">
{{ t('Final:') }} <strong>{{ formatCents(simResult.final_cents) }}</strong> {{ t('· contribuído') }} {{ formatCents(simResult.contributed_cents) }} {{ t('· juros') }} {{ formatCents(simResult.interest_cents) }} {{ t('em {0} meses.', [simResult.months]) }}
      </p>
    </section>
    <section v-if="subscriptions" class="rounded-xl border border-line bg-surface p-5 space-y-2" aria-labelledby="subs-title">
      <h2 id="subs-title" class="text-base font-semibold text-ink">{{ t('Custo anual das subscrições') }}</h2>
      <p class="text-sm text-ink">{{ t('Total:') }} <strong>{{ t('{0}/ano', [formatCents(subscriptions.total_annual_cents)]) }}</strong> <span class="text-muted">{{ t('(recorrentes ativos, anualizado)') }}</span></p>
      <ul class="text-sm text-muted space-y-1">
        <li v-for="item in subscriptions.items" :key="item.name">{{ item.name }} · {{ t('{0}/ano', [formatCents(item.annual_cents)]) }}</li>
      </ul>
      <p v-if="subscriptions.items.length === 0" class="text-sm text-muted">{{ t('Sem pagamentos recorrentes ativos.') }}</p>
    </section>
  </div>
</template>
