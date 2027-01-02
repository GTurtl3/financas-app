<script setup>
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { reportService } from '../services/reportService.js';
import { formatCents, formatLocaleNumber, formatSignedCents, maskSensitiveText, parseEurosToCents, parseLocaleDecimal } from '../utils/formatters.js';
import { backendText } from '../utils/backendText.js';
import { useActionBusy } from '../composables/useActionBusy.js';
const now = new Date();
const year = ref(now.getFullYear());
const month = ref(now.getMonth() + 1);
const report = ref(null);
const irs = ref(null);
const subscriptions = ref(null);
const errorMessage = ref('');
const sim = reactive({ initialEuros: '1000', monthlyEuros: '100', ratePercent: '5', years: '10' });
const simResult = ref(null);
const reportMode = ref('MONTHLY'); // 'MONTHLY' | 'ANNUAL'
const categoryQuery = ref('');
const { isBusy, run: runBusy } = useActionBusy();
const filteredCategories = computed(() => {
  const needle = categoryQuery.value.trim().toLowerCase();
  if (!needle) return sortedCategories.value;
  return sortedCategories.value.filter((row) => `${row.category} ${backendText(row.type)}`.toLowerCase().includes(needle));
});
// Resultado da simulação fica stale ao mudar qualquer entrada.
watch(sim, () => { simResult.value = null; });
const { sortKey, sortDir, toggleSort, sortedRows: sortedCategories } = useSortable({
  key: 'reports-categories',
  rows: () => report.value?.by_category ?? [],
  columns: { category: {}, type: {}, total_cents: { defaultDir: 'desc' } },
  defaultSort: { key: 'category', dir: 'asc' }
});
function validYearMonth() {
  if (!Number.isInteger(year.value) || year.value < 1900 || year.value > 2100) {
    errorMessage.value = t('Ano inválido (1900–2100).');
    return false;
  }
  if (reportMode.value === 'MONTHLY' && (!Number.isInteger(month.value) || month.value < 1 || month.value > 12)) {
    errorMessage.value = t('Mês inválido (1–12).');
    return false;
  }
  return true;
}
async function loadMonthly() {
  errorMessage.value = '';
  reportMode.value = 'MONTHLY';
  irs.value = null; // resumo IRS não fica visível após relatório mensal
  if (!validYearMonth()) return;
  await runBusy('report', async () => {
    try { report.value = await reportService.monthly(year.value, month.value); }
    catch (e) { errorMessage.value = e.message; }
  });
}
async function loadAnnual() {
  errorMessage.value = '';
  reportMode.value = 'ANNUAL';
  if (!validYearMonth()) return;
  await runBusy('report', async () => {
    try {
      report.value = await reportService.annual(year.value);
      irs.value = await reportService.irs(year.value);
    } catch (e) { errorMessage.value = e.message; }
  });
}
async function exportCsv() { if (!validYearMonth()) return; await runBusy('export', async () => { try { await reportService.exportCsv(year.value, reportMode.value === 'MONTHLY' ? month.value : null); } catch (e) { errorMessage.value = e.message; } }); }
async function runSimulation() {
  errorMessage.value = '';
  const initial = parseEurosToCents(sim.initialEuros);
  const monthly = parseEurosToCents(sim.monthlyEuros);
  const rate = parseLocaleDecimal(sim.ratePercent);
  const years = Number(sim.years);
  if (initial === null || initial < 0 || monthly === null || monthly < 0
    || rate === null || rate < 0 || !Number.isInteger(years) || years < 1 || years > 60) {
    simResult.value = null;
    errorMessage.value = t('Simulação inválida: verifica valores, taxa (ex.: 3,5) e anos (1–60). Nada foi convertido para 0.');
    return;
  }
  await runBusy('simulation', async () => {
    try {
      simResult.value = await reportService.compound({
        initial_cents: initial, monthly_cents: monthly,
        annual_rate_percent: rate, years
      });
    } catch (e) { errorMessage.value = e.message; }
  });
}
onMounted(async () => {
  await loadMonthly();
  try {
    subscriptions.value = await reportService.subscriptionsCost();
  } catch (e) {
    errorMessage.value = t('Não foi possível carregar o custo das subscrições: {0}', [e.message]);
  }
  await runSimulation();
});
import PageHeader from '../components/layout/PageHeader.vue';
import UiButton from '../components/ui/UiButton.vue';
import SortableTh from '../components/SortableTh.vue';
import { useSortable } from '../composables/useSortable.js';
import ErrorSummary from '../components/layout/ErrorSummary.vue';
</script>
<template>
  <div class="space-y-6">
    <PageHeader :parent-label="t('Avançado')" parent-to="/mais" :title="t('Relatórios e simuladores')" :description="t('Relatório mensal/anual, export CSV, resumo tipo IRS e simulações locais.')" />
    <ErrorSummary :message="errorMessage" />
    <section class="rounded-xl border border-line bg-surface p-5 space-y-4" aria-labelledby="relatorio-title">
      <div class="flex flex-wrap gap-3 items-end">
        <h2 id="relatorio-title" class="text-base font-semibold text-ink mr-auto">{{ t('Relatório') }}</h2>
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Ano') }} <input v-model.number="year" type="number" class="min-h-11 w-24 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Mês') }} <input v-model.number="month" type="number" min="1" max="12" class="min-h-11 w-20 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
        <UiButton type="button" :disabled="isBusy('report')" :aria-pressed="reportMode === 'MONTHLY'" variant="dark" @click="loadMonthly">{{ t('Mensal') }}</UiButton>
        <UiButton type="button" :disabled="isBusy('report')" :aria-pressed="reportMode === 'ANNUAL'" variant="secondary" @click="loadAnnual">{{ t('Anual + IRS') }}</UiButton>
        <span class="text-xs text-muted">{{ t('Export CSV não encriptado: pede PIN.') }}</span>
        <UiButton type="button" variant="secondary" :disabled="isBusy('export') || !Number.isInteger(year) || year < 1900 || year > 2100 || (reportMode === 'MONTHLY' && (!Number.isInteger(month) || month < 1 || month > 12))" @click="exportCsv">{{ reportMode === 'MONTHLY' ? t('Exportar CSV do mês') : t('Exportar CSV do ano') }}</UiButton>
      </div>
      <div v-if="report" class="space-y-3">
        <p class="text-sm text-ink">
          <strong>{{ report.period }}</strong> {{ t('· entradas') }} {{ formatCents(report.income_cents) }} {{ t('· despesas') }} {{ formatCents(report.expenses_cents) }} {{ t('· saldo') }} {{ formatSignedCents(report.net_cents) }} {{ t('· taxa de poupança') }} {{ formatLocaleNumber(report.savings_rate_percent, 1) }}% · {{ t('{0} movimentos', [report.transactions_count]) }}
        </p>
        <label class="flex max-w-sm flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Pesquisar categorias') }}
          <input v-model="categoryQuery" type="search" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" :placeholder="t('Pesquisar categorias')" />
        </label>
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <caption class="sr-only">{{ t('Totais por categoria') }}</caption>
            <thead><tr class="text-left text-xs text-muted"><SortableTh class="py-1 pr-3" column="category" :label="t('Categoria')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /><SortableTh class="py-1 pr-3" column="type" :label="t('Tipo')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /><SortableTh class="py-1" column="total_cents" align="right" :label="t('Total')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></tr></thead>
            <tbody>
              <tr v-for="(row, idx) in filteredCategories" :key="`${row.category}-${row.type}-${idx}`" class="border-t border-line">
                <td class="py-1 pr-3 text-ink">{{ maskSensitiveText(row.category) }}</td>
                <td class="py-1 pr-3 text-muted">{{ backendText(row.type) }}</td>
                <td class="py-1 text-right tabular-nums text-ink">{{ formatSignedCents(row.total_cents) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="report.top_expenses.length" class="text-sm text-muted">
{{ t('Top despesas:') }} {{ report.top_expenses.map((item) => `${maskSensitiveText(item.description)} (${formatCents(item.total_cents)})`).join(' · ') }}
        </p>
      </div>
      <div v-if="irs" class="rounded-lg bg-surface-2 border border-line p-3 text-sm text-ink-2" role="status">
{{ t('Resumo IRS') }} {{ irs.year }}{{ t(': entradas') }} {{ formatCents(irs.income_cents) }} {{ t('· despesas') }} {{ formatCents(irs.expenses_cents) }} {{ t('· dividendos') }} {{ formatCents(irs.dividends_cents) }}.
        <span class="text-muted">{{ backendText(irs.disclaimer) }}</span>
      </div>
    </section>
    <details class="rounded-xl border border-line bg-surface px-5 py-2">
      <summary class="min-h-11 cursor-pointer py-2 text-base font-semibold text-ink">{{ t('Simulador juros compostos / poupança mensal') }}</summary>
      <div class="space-y-4 pb-4">
      <form class="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end" @submit.prevent="runSimulation">
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Inicial (€)') }} <input v-model="sim.initialEuros" type="text" inputmode="decimal" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Poupança/mês (€)') }} <input v-model="sim.monthlyEuros" type="text" inputmode="decimal" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Taxa anual (%)') }} <input v-model="sim.ratePercent" type="text" inputmode="decimal" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Anos') }} <input v-model="sim.years" type="number" min="1" max="60" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
        <UiButton type="submit" :disabled="isBusy('simulation')" variant="primary">{{ isBusy('simulation') ? t('A simular…') : t('Simular') }}</UiButton>
      </form>
      <p v-if="simResult" class="text-sm text-ink">
{{ t('Final:') }} <strong>{{ formatCents(simResult.final_cents) }}</strong> {{ t('· contribuído') }} {{ formatCents(simResult.contributed_cents) }} {{ t('· juros') }} {{ formatCents(simResult.interest_cents) }} {{ t('em {0} meses.', [simResult.months]) }}
      </p>
      </div>
    </details>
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
