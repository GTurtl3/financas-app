<script setup>
// Imports
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { statsService } from '../services/statsService.js';
import { insightsService } from '../services/insightsService.js';
import { accountService } from '../services/accountService.js';
import { formatCents, formatLocaleNumber } from '../utils/formatters.js';
import { createRequestSequencer } from '../utils/requestSequence.js';
import { parseStatsQuery, statsQuery } from '../utils/queryState.js';
import MonthlyEvolutionBarChart from '../components/stats/MonthlyEvolutionBarChart.vue';
import PeriodEvolutionChart from '../components/stats/PeriodEvolutionChart.vue';
import PeriodComparisonTable from '../components/stats/PeriodComparisonTable.vue';
import StatsCategoryBreakdown from '../components/stats/StatsCategoryBreakdown.vue';
import StatsFiltersBar from '../components/stats/StatsFiltersBar.vue';
import StatsInsights from '../components/stats/StatsInsights.vue';
import StatsPeopleTable from '../components/stats/StatsPeopleTable.vue';
import UiAlert from '../components/ui/UiAlert.vue';
import UiCard from '../components/ui/UiCard.vue';
import UiErrorState from '../components/ui/UiErrorState.vue';
import UiLoadingState from '../components/ui/UiLoadingState.vue';
import UiMetricCard from '../components/ui/UiMetricCard.vue';

// Variables
const route = useRoute();
const router = useRouter();
const initialState = parseStatsQuery(route.query);
const accounts = ref([]);
const viewMode = ref(initialState.viewMode);
const selectedYear = ref(initialState.selectedYear);
const availableYears = ref([]);
const drilldownPeriod = ref(initialState.drilldownPeriod);

const periodsData = ref(null);
const overviewData = ref(null);
const loading = ref(true);
const insights = ref(null);
const errorMessage = ref('');

const filters = reactive(initialState.filters);

const anomalyLabel = (code) => ({
  CATEGORY_TYPE_MISMATCH: t('Categoria incompatível com o tipo do movimento'),
  SIGN_TYPE_MISMATCH: t('Sinal incompatível com o tipo (excluído dos totais)'),
  UNCATEGORIZED: t('Sem categoria (valor bruto)'),
  TRANSFER_LIKE_GROSS: t('Transferências TRF contam como fluxo bruto'),
  LARGE_MOVEMENTS: t('Movimentos grandes (≥ 1 000 €)'),
  GROSS_CHURN_YEAR: t('Ano com muito movimento bruto e líquido pequeno')
}[code] || code);

// Em drilldown os totais são os do período selecionado (overview), não os
// do ano inteiro (periods) — o rótulo diz o mês/ano em foco.
const activeTotals = computed(() =>
  (viewMode.value === 'CUSTOM' || drilldownPeriod.value)
    ? overviewData.value?.totals
    : periodsData.value?.totals
);

const totalsScope = computed(() => {
  const account = filters.accountId
    ? (accounts.value.find((a) => String(a.id) === String(filters.accountId))?.name || t('conta selecionada'))
    : t('todas as contas');
  const mode = filters.mode === 'REAL_COST' ? t('custo real') : t('fluxo de caixa');
  let period;
  if (drilldownPeriod.value) period = drilldownPeriod.value;
  else if (viewMode.value === 'MONTH') period = t('ano {0}', [selectedYear.value]);
  else if (viewMode.value === 'YEAR') period = t('todos os anos');
  else period = (filters.startDate || filters.endDate)
    ? t('{0} a {1}', [filters.startDate || '…', filters.endDate || '…'])
    : t('todo o histórico');
  return t('{0} · {1} · {2}', [period, account, mode]);
});

const categorySubtitle = computed(() => {
  if (drilldownPeriod.value) return t('Filtro ativo: {0}', [drilldownPeriod.value]);
  if (viewMode.value === 'MONTH') return t('Ano {0}', [selectedYear.value]);
  if (viewMode.value === 'YEAR') return t('Todos os anos');
  return t('Período personalizado');
});

// Helper Methods
function buildPeriodDateRange(period) {
  if (period.includes('-')) {
    const [y, m] = period.split('-').map(Number);
    const lastDay = String(new Date(y, m, 0).getDate()).padStart(2, '0');
    return {
      startDate: `${y}-${String(m).padStart(2, '0')}-01`,
      endDate: `${y}-${String(m).padStart(2, '0')}-${lastDay}`
    };
  }
  return { startDate: `${period}-01-01`, endDate: `${period}-12-31` };
}

function getOverviewDateRange() {
  if (viewMode.value === 'CUSTOM') {
    return { startDate: filters.startDate, endDate: filters.endDate };
  }
  if (drilldownPeriod.value) {
    return buildPeriodDateRange(drilldownPeriod.value);
  }
  if (viewMode.value === 'MONTH') {
    return { startDate: `${selectedYear.value}-01-01`, endDate: `${selectedYear.value}-12-31` };
  }
  return { startDate: '', endDate: '' };
}

function applyQuickPreset(preset) {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');

  if (preset === 'THIS_MONTH') {
    const lastDay = String(new Date(year, now.getMonth() + 1, 0).getDate()).padStart(2, '0');
    filters.startDate = `${year}-${month}-01`;
    filters.endDate = `${year}-${month}-${lastDay}`;
  } else if (preset === 'THIS_YEAR') {
    filters.startDate = `${year}-01-01`;
    filters.endDate = `${year}-12-31`;
  } else {
    filters.startDate = '';
    filters.endDate = '';
  }

  loadAllStats();
}

// Main Logic
const statsSeq = createRequestSequencer();

function syncQuery() {
  const query = statsQuery({ viewMode: viewMode.value, selectedYear: selectedYear.value, drilldownPeriod: drilldownPeriod.value, filters });
  if (JSON.stringify(query) !== JSON.stringify(route.query)) router.replace({ query });
}

async function loadOverviewOnly(token = statsSeq.next()) {
  const range = getOverviewDateRange();
  const data = await statsService.getOverview({
    mode: filters.mode,
    accountId: filters.accountId,
    startDate: range.startDate,
    endDate: range.endDate
  });
  if (!statsSeq.isCurrent(token)) return;
  overviewData.value = data;
}

async function loadAllStats(resetDrilldown = false) {
  if (resetDrilldown) drilldownPeriod.value = null;
  syncQuery();
  if (viewMode.value === 'CUSTOM' && filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
    errorMessage.value = t('A data de início é posterior à data de fim. Corrige o intervalo.');
    return;
  }
  const token = statsSeq.next();
  loading.value = true;
  errorMessage.value = '';

  try {
    if (viewMode.value === 'CUSTOM') {
      await loadOverviewOnly(token);
    } else {
      const pRes = await statsService.getPeriods({
        granularity: viewMode.value,
        mode: filters.mode,
        year: viewMode.value === 'MONTH' ? selectedYear.value : undefined,
        accountId: filters.accountId
      });
      if (!statsSeq.isCurrent(token)) return;
      periodsData.value = pRes;
      availableYears.value = pRes.available_years;
      if (viewMode.value === 'MONTH' && pRes.year) {
        selectedYear.value = pRes.year;
      }
      await loadOverviewOnly(token);
    }
  } catch (error) {
    if (statsSeq.isCurrent(token)) errorMessage.value = error.message;
  } finally {
    if (statsSeq.isCurrent(token)) loading.value = false;
  }
}

function setMode(nextMode) {
  if (filters.mode === nextMode) return;
  filters.mode = nextMode;
  loadAllStats(false);
}

function setViewMode(nextView) {
  if (viewMode.value === nextView) return;
  viewMode.value = nextView;
  loadAllStats(true);
}

async function handleSelectPeriod(period) {
  drilldownPeriod.value = drilldownPeriod.value === period ? null : period;
  syncQuery();
  errorMessage.value = '';
  const token = statsSeq.next();
  try {
    await loadOverviewOnly(token);
  } catch (error) {
    if (statsSeq.isCurrent(token)) errorMessage.value = error.message;
  }
}

// Categoria clicável: abre Movimentos filtrados (pesquisa + intervalo ativo).
function categoryMovementsLink(cat) {
  const range = getOverviewDateRange();
  const query = {};
  if (cat.category_id) query.categoryId = String(cat.category_id);
  else query.uncategorized = 'true'; // Sem Categoria não é texto de pesquisa
  if (range.startDate) query.startDate = range.startDate;
  if (range.endDate) query.endDate = range.endDate;
  return { path: '/movimentos', query };
}

watch(() => route.query, (query) => {
  const next = parseStatsQuery(query);
  const current = { viewMode: viewMode.value, selectedYear: selectedYear.value, drilldownPeriod: drilldownPeriod.value, filters: { ...filters } };
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  viewMode.value = next.viewMode;
  selectedYear.value = next.selectedYear;
  drilldownPeriod.value = next.drilldownPeriod;
  Object.assign(filters, next.filters);
  loadAllStats(false);
});

// Lifecycle
const secondaryError = ref('');
onMounted(async () => {
  // Falhas secundárias são visíveis (não catch vazio): sem contas o filtro
  // fica incompleto e sem insights a secção desaparece — o utilizador sabe.
  accountService.getAll()
    .then((v) => { accounts.value = v; })
    .catch((error) => { secondaryError.value = t('Não foi possível carregar as contas: {0}', [error.message]); });
  insightsService.getInsights()
    .then((data) => { insights.value = data; })
    .catch((error) => { secondaryError.value = t('Não foi possível carregar os insights: {0}', [error.message]); });
  await loadAllStats(true);
});
import PageHeader from '../components/layout/PageHeader.vue';
</script>

<template>
  <div class="space-y-6">
    <PageHeader :title="t('Análise')" :description="t('Como o dinheiro entra, sai e muda ao longo do tempo.')" />

    <StatsInsights :insights="insights" :selected-year="selectedYear" />

    <StatsFiltersBar :view-mode="viewMode" :mode="filters.mode" :filters="filters"
      :accounts="accounts" :selected-year="selectedYear" :available-years="availableYears"
      @view-mode="setViewMode" @mode="setMode" @reload="loadAllStats"
      @preset="applyQuickPreset" @update:selected-year="selectedYear = $event" />

    <UiErrorState v-if="errorMessage" :message="errorMessage" autofocus
      :retry-label="t('Tentar outra vez')" @retry="loadAllStats(false)" />
    <UiAlert v-if="secondaryError" variant="warning" class="px-4 py-2.5">{{ secondaryError }}</UiAlert>

    <UiLoadingState v-if="loading" :label="t('A calcular estatísticas...')" />

    <template v-else-if="activeTotals && overviewData">
      <!-- KPIs -->
      <p class="text-sm text-muted">{{ t('Âmbito dos totais: {0}.', [totalsScope]) }}</p>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <UiMetricCard :title="t('Entradas')" :value="formatCents(activeTotals.income)" tone="positive" />
        <UiMetricCard :title="t('Despesas')" :value="formatCents(activeTotals.expense)" tone="negative" />
        <UiMetricCard :title="t('Balanço Líquido')" :value="formatCents(activeTotals.net)"
          :tone="activeTotals.net >= 0 ? 'positive' : 'negative'" />
        <UiMetricCard :title="t('Taxa de Poupança')" tone="accent"
          :value="activeTotals.savings_rate !== null ? `${formatLocaleNumber(activeTotals.savings_rate, 1)}%` : '—'" />
      </div>

      <p v-if="activeTotals.internal_transfers_excluded?.pairs" class="text-sm text-muted" role="status">
        {{ t('{0} transferências internas prováveis excluídas de entradas/despesas ({1}). Liga os pares em Movimentos para confirmar.', [activeTotals.internal_transfers_excluded.pairs, formatCents(activeTotals.internal_transfers_excluded.amount)]) }}
      </p>

      <details class="space-y-6">
        <summary class="min-h-11 cursor-pointer rounded-xl border border-line bg-surface px-5 py-3 text-base font-semibold text-ink">{{ t('Detalhe da análise') }}</summary>
      <details v-if="overviewData.audit" class="bg-surface rounded-xl border border-line p-5 shadow-xs">
        <summary class="min-h-11 cursor-pointer py-2 text-base font-semibold text-ink">{{ t('Auditoria dos cálculos') }}</summary>
        <div class="space-y-2">
        <p class="text-sm text-muted">
          {{ filters.mode === 'REAL_COST'
            ? t('Custo Real: entradas/despesas pelo tipo do movimento; transferências e acertos de dívida excluídos; reembolsos reduzem despesas.')
            : t('Fluxo de Caixa: entradas/saídas pelo sinal; transferências excluídas.') }}
          {{ t('Incluídos: {0} movimentos. Excluídos: {1} pares de transferências internas, {2} transferências, {3} acertos de dívida.',
            [overviewData.audit.included.transactions, overviewData.audit.excluded.internal_transfer_pairs,
             overviewData.audit.excluded.transfers, overviewData.audit.excluded.debt_settlements]) }}
        </p>
        <p class="text-sm text-muted">
          {{ t('Reconciliação: soma dos movimentos {0} · fluxo líquido {1} · diferença explicada {2}. Saldo inicial das contas {3} · saldo atual {4}.',
            [formatCents(overviewData.audit.reconciliation.movements_sum),
             formatCents(overviewData.audit.reconciliation.flow_net),
             formatCents(overviewData.audit.reconciliation.difference),
             formatCents(overviewData.audit.reconciliation.accounts_initial_balance),
             formatCents(overviewData.audit.reconciliation.accounts_current_balance)]) }}
        </p>
        <ul v-if="overviewData.audit.anomalies.length" class="space-y-1 text-sm text-ink">
          <li v-for="a in overviewData.audit.anomalies" :key="a.code + (a.year || '')">
            ⚠ {{ anomalyLabel(a.code) }}<template v-if="a.year"> {{ a.year }}</template>:
            {{ a.count }} · {{ formatCents(a.amount) }}
            <template v-if="a.code === 'TRANSFER_LIKE_GROSS'">
              ({{ t('entradas {0} · saídas {1}', [formatCents(a.amount_in), formatCents(a.amount_out)]) }})
            </template>
          </li>
        </ul>
        </div>
      </details>

      <!-- Gráfico de Evolução por Período (Mensal ou Anual) -->
      <UiCard v-if="viewMode !== 'CUSTOM' && periodsData" class="space-y-3">
        <h2 class="text-base font-semibold text-ink">
          {{ viewMode === 'MONTH' ? t('Evolução Mensal ({0})', [selectedYear]) : t('Comparação Anual') }}
        </h2>
        <PeriodEvolutionChart :periods="periodsData.periods" :granularity="viewMode" />
      </UiCard>

      <!-- Tabela Comparativa + Categorias (com Drill-down) -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div class="lg:col-span-7">
          <PeriodComparisonTable
            v-if="viewMode !== 'CUSTOM' && periodsData"
            :periods="periodsData.periods"
            :granularity="viewMode"
            :selected-period="drilldownPeriod"
            @select-period="handleSelectPeriod"
          />
          <UiCard v-else class="space-y-4">
            <h2 class="text-base font-semibold text-ink">{{ t('Evolução Mensal (Intervalo Personalizado)') }}</h2>
            <MonthlyEvolutionBarChart :months="overviewData.monthly_evolution" />
          </UiCard>
        </div>

        <StatsCategoryBreakdown class="lg:col-span-5" :categories="overviewData.by_category"
          :subtitle="categorySubtitle" :drilldown-period="drilldownPeriod"
          :link-for="categoryMovementsLink"
          @clear-filter="handleSelectPeriod(drilldownPeriod)" />
      </div>

      <StatsPeopleTable :people="overviewData.people_breakdown" />
      </details>
    </template>
  </div>
</template>
