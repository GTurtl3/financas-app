<script setup>
// Imports
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { computed, onMounted, reactive, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { statsService } from '../services/statsService.js';
import { insightsService } from '../services/insightsService.js';
import { accountService } from '../services/accountService.js';
import { formatCents, formatLocaleNumber } from '../utils/formatters.js';
import { createRequestSequencer } from '../utils/requestSequence.js';
import SummaryStatCard from '../components/dashboard/SummaryStatCard.vue';
import CategoryDoughnutChart from '../components/stats/CategoryDoughnutChart.vue';
import MonthlyEvolutionBarChart from '../components/stats/MonthlyEvolutionBarChart.vue';
import PeriodEvolutionChart from '../components/stats/PeriodEvolutionChart.vue';
import PeriodComparisonTable from '../components/stats/PeriodComparisonTable.vue';
import SortableTh from '../components/SortableTh.vue';
import { useSortable } from '../composables/useSortable.js';

// Variables
const accounts = ref([]);
const viewMode = ref('MONTH'); // 'MONTH' | 'YEAR' | 'CUSTOM'
const selectedYear = ref(new Date().getFullYear());
const availableYears = ref([]);
const drilldownPeriod = ref(null);

const periodsData = ref(null);
const overviewData = ref(null);
const loading = ref(false);
const insights = ref(null);
const errorMessage = ref('');

const filters = reactive({
  mode: 'REAL_COST',
  startDate: '',
  endDate: '',
  accountId: ''
});

const { sortKey: peopleSortKey, sortDir: peopleSortDir, toggleSort: togglePeopleSort, sortedRows: sortedPeople } = useSortable({
  key: 'stats-people',
  rows: () => overviewData.value?.people_breakdown ?? [],
  columns: {
    name: {},
    owed_to_me_total: { defaultDir: 'desc' },
    paid_me_total: { defaultDir: 'desc' },
    i_owe_total: { defaultDir: 'desc' },
    i_paid_total: { defaultDir: 'desc' },
    net_balance: { defaultDir: 'desc' }
  },
  defaultSort: { key: 'name', dir: 'asc' }
});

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
  const query = { search: cat.category_name };
  if (cat.category_id) query.categoryId = String(cat.category_id);
  if (range.startDate) query.startDate = range.startDate;
  if (range.endDate) query.endDate = range.endDate;
  return { path: '/movimentos', query };
}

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
import ErrorSummary from '../components/layout/ErrorSummary.vue';
</script>

<template>
  <div class="space-y-6">
    <PageHeader :title="t('Análise')" :description="t('Como o dinheiro entra, sai e muda ao longo do tempo.')" />
    <details v-if="insights && (insights.price_rises.length || insights.anomalies.length || insights.person_costs.length)" class="rounded-xl border border-line bg-surface px-4 py-2">
      <summary class="cursor-pointer py-2 font-semibold text-ink">{{ t('Insights') }}</summary>
    <section v-if="insights && (insights.price_rises.length || insights.anomalies.length || insights.person_costs.length)" class="rounded-xl border border-line bg-surface p-4" aria-labelledby="insights-titulo">
      <h2 id="insights-titulo" class="text-lg font-semibold text-ink">{{ t('Insights') }}</h2>
      <p class="mt-1 text-xs text-muted">{{ t('Âmbito: subidas vs mediana dos pagamentos anteriores do recorrente; anomalias = mês atual vs mediana dos 6 meses anteriores; custo por pessoa = total desde sempre (meses mostrados: últimos 12).') }}</p>
      <ul v-if="insights.price_rises.length" class="mt-2 space-y-1 text-sm text-ink">
        <li v-for="rise in insights.price_rises" :key="rise.recurring_id" class="flex flex-wrap items-center justify-between gap-2">
          <span>{{ t('Subida de preço:') }} <strong>{{ rise.name }}</strong> {{ t('passou para') }} {{ formatCents(rise.latest_amount) }}
          (+{{ formatLocaleNumber(rise.increase_percent, 1) }}{{ t('% vs mediana anterior') }} {{ formatCents(rise.previous_median) }}).</span>
          <RouterLink :to="{ path: '/planeamento', query: { tab: 'RECURRING' } }" class="shrink-0 text-xs font-medium text-accent underline" :aria-label="t('Rever recorrente {0} no planeamento', [rise.name])">{{ t('Rever recorrente') }}</RouterLink>
        </li>
      </ul>
      <ul v-if="insights.anomalies.length" class="mt-2 space-y-1 text-sm text-ink">
        <li v-for="item in insights.anomalies" :key="item.category" class="flex flex-wrap items-center justify-between gap-2">
          <span>{{ t('Despesa anómala em') }} <strong>{{ item.category }}</strong>: {{ formatCents(-item.current_month_spent) }} {{ t('este mês,') }} {{ formatLocaleNumber(item.ratio, 1) }}{{ t('× a mediana dos meses anteriores (') }}{{ formatCents(-item.previous_median) }}).</span>
          <RouterLink :to="{ path: '/movimentos', query: { search: item.category } }" class="shrink-0 text-xs font-medium text-accent underline" :aria-label="t('Ver movimentos de {0}', [item.category])">{{ t('Ver movimentos') }}</RouterLink>
        </li>
      </ul>
      <div v-if="insights.person_costs.length" class="mt-3">
        <h3 class="text-sm font-bold text-ink">{{ t('Custo por pessoa/entidade (total; meses: últimos 12)') }}</h3>
        <ul class="mt-1 space-y-1 text-sm text-ink">
          <li v-for="person in insights.person_costs.slice(0, 5)" :key="person.person_id" class="flex flex-wrap items-center justify-between gap-2">
            <span>{{ person.name }}: {{ formatCents(-person.total) }} {{ t('no total') }} <span class="text-muted">({{ person.months.map((m) => `${m.month}: ${formatCents(-m.cost)}`).join(' · ') }})</span></span>
            <RouterLink to="/pessoas" class="shrink-0 text-xs font-medium text-accent underline" :aria-label="t('Abrir perfil de {0}', [person.name])">{{ t('Abrir perfil') }}</RouterLink>
          </li>
        </ul>
      </div>
      <p class="mt-3 text-sm">
        <a :href="insightsService.annualCsvUrl(selectedYear)" class="font-medium text-accent underline" download>
{{ t('Exportar CSV') }} {{ selectedYear }} {{ t('(para IRS/contabilidade)') }} </a>
        <span class="text-muted"> {{ t('— exportação local genérica, não é documento fiscal oficial.') }}</span>
      </p>
    </section>
    </details>

    <!-- Cabeçalho e Alternadores -->
    <div class="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">

      <div class="flex flex-wrap items-center gap-3">
        <!-- Vista Temporal -->
        <div class="inline-flex rounded-xl bg-surface-3 p-1">
          <button
            type="button"
            class="rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors"
            :class="viewMode === 'MONTH' ? 'bg-surface text-ink shadow-sm' : 'text-ink-2 hover:text-ink'"
            :aria-pressed="viewMode === 'MONTH'" @click="setViewMode('MONTH')"
          >
{{ t('Mensal') }} </button>
          <button
            type="button"
            class="rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors"
            :class="viewMode === 'YEAR' ? 'bg-surface text-ink shadow-sm' : 'text-ink-2 hover:text-ink'"
            :aria-pressed="viewMode === 'YEAR'" @click="setViewMode('YEAR')"
          >
{{ t('Anual') }} </button>
          <button
            type="button"
            class="rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors"
            :class="viewMode === 'CUSTOM' ? 'bg-surface text-ink shadow-sm' : 'text-ink-2 hover:text-ink'"
            :aria-pressed="viewMode === 'CUSTOM'" @click="setViewMode('CUSTOM')"
          >
{{ t('Personalizado') }} </button>
        </div>

        <!-- Modo Custo Real / Fluxo de Caixa -->
        <div class="inline-flex rounded-xl bg-surface-3 p-1">
          <button
            type="button"
            class="rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors"
            :class="filters.mode === 'REAL_COST' ? 'bg-inkbtn text-inkbtn-ink shadow-sm' : 'text-ink-2 hover:text-ink'"
            :aria-pressed="filters.mode === 'REAL_COST'" @click="setMode('REAL_COST')"
          >
{{ t('Custo Real') }} </button>
          <button
            type="button"
            class="rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors"
            :class="filters.mode === 'CASH_FLOW' ? 'bg-inkbtn text-inkbtn-ink shadow-sm' : 'text-ink-2 hover:text-ink'"
            :aria-pressed="filters.mode === 'CASH_FLOW'" @click="setMode('CASH_FLOW')"
          >
{{ t('Fluxo de Caixa') }} </button>
        </div>
      </div>
    </div>

    <!-- Barra de Filtros -->
    <div class="bg-surface rounded-xl border border-line p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap items-center gap-3 text-sm">
        <div v-if="viewMode === 'MONTH'" class="flex items-center gap-2">
          <span class="text-xs font-medium text-ink-2">{{ t('Ano:') }}</span>
          <select
            v-model="selectedYear"
            class="rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-semibold"
            @change="loadAllStats(true)"
          >
            <option v-if="availableYears.length === 0" :value="selectedYear">{{ selectedYear }}</option>
            <option v-for="yr in availableYears" :key="yr" :value="yr">{{ yr }}</option>
          </select>
        </div>

        <template v-if="viewMode === 'CUSTOM'">
          <div class="flex items-center gap-1.5">
            <span class="text-xs text-muted">{{ t('De:') }}</span>
            <input v-model="filters.startDate" type="date" class="rounded-lg border border-line-strong px-2.5 py-1.5 text-xs" @change="loadAllStats(false)" />
          </div>
          <div class="flex items-center gap-1.5">
            <span class="text-xs text-muted">{{ t('Até:') }}</span>
            <input v-model="filters.endDate" type="date" class="rounded-lg border border-line-strong px-2.5 py-1.5 text-xs" @change="loadAllStats(false)" />
          </div>
        </template>

        <select v-model="filters.accountId" class="rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs" @change="loadAllStats(false)">
          <option value="">{{ t('Todas as contas') }}</option>
          <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
        </select>
      </div>

      <div v-if="viewMode === 'CUSTOM'" class="flex items-center gap-1.5">
        <button type="button" class="rounded-md border border-line-strong px-2.5 py-1 text-xs text-ink-2 hover:bg-surface-2" @click="applyQuickPreset('THIS_MONTH')">
{{ t('Este mês') }} </button>
        <button type="button" class="rounded-md border border-line-strong px-2.5 py-1 text-xs text-ink-2 hover:bg-surface-2" @click="applyQuickPreset('THIS_YEAR')">
{{ t('Este ano') }} </button>
        <button type="button" class="rounded-md border border-line-strong px-2.5 py-1 text-xs text-ink-2 hover:bg-surface-2" @click="applyQuickPreset('ALL')">
{{ t('Tudo') }} </button>
      </div>
    </div>

    <ErrorSummary :message="errorMessage" />
    <p v-if="secondaryError" role="alert" class="rounded-xl border border-warning-line bg-warning-soft px-4 py-2.5 text-sm text-warning-ink">{{ secondaryError }}</p>

    <div v-if="loading" class="text-sm text-muted">{{ t('A calcular estatísticas...') }}</div>

    <template v-else-if="activeTotals && overviewData">
      <!-- KPIs -->
      <p class="text-sm text-muted">{{ t('Âmbito dos totais: {0}.', [totalsScope]) }}</p>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <SummaryStatCard :title="t('Entradas')" :value="formatCents(activeTotals.income)" tone="positive" />
        <SummaryStatCard :title="t('Despesas')" :value="formatCents(activeTotals.expense)" tone="negative" />
        <SummaryStatCard
          :title="t('Balanço Líquido')"
          :value="formatCents(activeTotals.net)"
         
          :tone="activeTotals.net >= 0 ? 'positive' : 'negative'"
        />
        <SummaryStatCard
          :title="t('Taxa de Poupança')"
          :value="activeTotals.savings_rate !== null ? `${formatLocaleNumber(activeTotals.savings_rate, 1)}%` : '—'"
         
          tone="accent"
        />
      </div>

      <p v-if="activeTotals.internal_transfers_excluded?.pairs" class="text-sm text-muted" role="status">
        {{ t('{0} transferências internas prováveis excluídas de entradas/despesas ({1}). Liga os pares em Movimentos para confirmar.', [activeTotals.internal_transfers_excluded.pairs, formatCents(activeTotals.internal_transfers_excluded.amount)]) }}
      </p>

      <details v-if="overviewData.audit" class="bg-surface rounded-xl border border-line p-5 shadow-sm">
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
      <div v-if="viewMode !== 'CUSTOM' && periodsData" class="bg-surface rounded-xl border border-line p-5 shadow-sm space-y-3">
        <h2 class="text-base font-semibold text-ink">
          {{ viewMode === 'MONTH' ? t('Evolução Mensal ({0})', [selectedYear]) : t('Comparação Anual') }}
        </h2>
        <PeriodEvolutionChart :periods="periodsData.periods" :granularity="viewMode" />
      </div>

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
          <div v-else class="bg-surface rounded-xl border border-line p-5 shadow-sm space-y-4">
            <h2 class="text-base font-semibold text-ink">{{ t('Evolução Mensal (Intervalo Personalizado)') }}</h2>
            <MonthlyEvolutionBarChart :months="overviewData.monthly_evolution" />
          </div>
        </div>

        <div class="lg:col-span-5 bg-surface rounded-xl border border-line p-5 shadow-sm space-y-4">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h2 class="text-base font-semibold text-ink">{{ t('Despesas por Categoria') }}</h2>
              <p class="text-xs text-muted">{{ categorySubtitle }}</p>
            </div>
            <button
              v-if="drilldownPeriod"
              type="button"
              class="text-xs font-medium text-accent hover:underline"
              @click="handleSelectPeriod(drilldownPeriod)"
            >
{{ t('Limpar filtro') }} </button>
          </div>

          <CategoryDoughnutChart :categories="overviewData.by_category" />

          <div v-if="overviewData.by_category.length > 0" class="divide-y divide-line pt-2">
            <RouterLink
              v-for="cat in overviewData.by_category"
              :key="cat.category_name"
              :to="categoryMovementsLink(cat)"
              class="flex min-h-11 items-center justify-between gap-2 py-2 text-xs hover:bg-surface-2"
              :aria-label="t('Ver movimentos de {0} no período selecionado', [cat.category_name])"
            >
              <div class="flex items-center gap-2">
                <span class="w-2.5 h-2.5 rounded-full" :style="{ backgroundColor: cat.category_color }"></span>
                <span class="font-medium text-ink">{{ cat.category_name }}</span>
                <span class="text-muted">({{ cat.transaction_count }})</span>
              </div>
              <div class="flex items-center gap-3">
                <span class="text-muted">{{ formatLocaleNumber(cat.percentage, 1) }}%</span>
                <span class="font-semibold text-ink w-20 text-right">{{ formatCents(cat.total_amount) }}</span>
              </div>
            </RouterLink>
          </div>
        </div>
      </div>

      <!-- Resumo por Pessoa -->
      <details class="bg-surface rounded-xl border border-line shadow-sm overflow-hidden">
        <summary class="min-h-11 cursor-pointer px-5 py-4 text-base font-semibold text-ink">{{ t('Resumo de Dívidas por Pessoa') }}</summary>
        <div class="px-5 py-4 border-b border-line flex items-center justify-between">
          <div>
            <h2 class="text-base font-semibold text-ink">{{ t('Resumo de Dívidas por Pessoa') }}</h2>
            <p class="text-xs text-muted">{{ t('Âmbito: desde sempre, todas as contas (não segue o filtro de período/conta acima).') }}</p>
          </div>
          <RouterLink to="/pessoas" class="text-xs font-medium text-positive hover:underline">{{ t('Gerir pessoas →') }}</RouterLink>
        </div>

        <div v-if="overviewData.people_breakdown.length === 0" class="p-5 text-sm text-muted text-center">
{{ t('Sem pessoas registadas.') }} </div>

        <table v-else class="w-full text-left text-sm">
          <thead class="bg-surface-2 border-b border-line text-xs uppercase text-muted">
            <tr>
              <SortableTh class="px-4 py-2.5" column="name" :label="t('Pessoa')" :active-key="peopleSortKey" :direction="peopleSortDir" @sort="togglePeopleSort" />
              <SortableTh class="px-4 py-2.5" column="owed_to_me_total" align="right" :label="t('Devem-me')" :active-key="peopleSortKey" :direction="peopleSortDir" @sort="togglePeopleSort" />
              <SortableTh class="px-4 py-2.5" column="paid_me_total" align="right" :label="t('Já Pagou')" :active-key="peopleSortKey" :direction="peopleSortDir" @sort="togglePeopleSort" />
              <SortableTh class="px-4 py-2.5" column="i_owe_total" align="right" :label="t('Eu Devo')" :active-key="peopleSortKey" :direction="peopleSortDir" @sort="togglePeopleSort" />
              <SortableTh class="px-4 py-2.5" column="i_paid_total" align="right" :label="t('Já Paguei')" :active-key="peopleSortKey" :direction="peopleSortDir" @sort="togglePeopleSort" />
              <SortableTh class="px-4 py-2.5" column="net_balance" align="right" :label="t('Saldo Líquido')" :active-key="peopleSortKey" :direction="peopleSortDir" @sort="togglePeopleSort" />
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr v-for="p in sortedPeople" :key="p.id">
              <td class="px-4 py-2.5 font-medium text-ink">{{ p.name }}</td>
              <td class="px-4 py-2.5 text-right text-ink-2">{{ formatCents(p.owed_to_me_total) }}</td>
              <td class="px-4 py-2.5 text-right text-ink-2">{{ formatCents(p.paid_me_total) }}</td>
              <td class="px-4 py-2.5 text-right text-ink-2">{{ formatCents(p.i_owe_total) }}</td>
              <td class="px-4 py-2.5 text-right text-ink-2">{{ formatCents(p.i_paid_total) }}</td>
              <td
                class="px-4 py-2.5 text-right font-bold"
                :class="p.net_balance > 0 ? 'text-positive' : p.net_balance < 0 ? 'text-negative' : 'text-muted'"
              >
                {{ formatCents(p.net_balance) }}
              </td>
            </tr>
          </tbody>
        </table>
      </details>
    </template>
  </div>
</template>