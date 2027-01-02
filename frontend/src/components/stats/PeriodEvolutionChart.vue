<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t, intlLocale, locale } = useI18n();
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Chart } from '../../utils/chartSetup.js';
import { applyChartTheme, onChartThemeChange, tokenColor } from '../../utils/chartTheme.js';
import SortableTh from '../SortableTh.vue';
import UiDataTable from '../ui/UiDataTable.vue';
import { useSortable } from '../../composables/useSortable.js';
import { formatEuros } from '../../utils/formatters.js';
import { PRIVACY_MASK, usePrivacyMode } from '../../composables/usePrivacyMode.ts';
const { privacyMasked } = usePrivacyMode();

applyChartTheme(Chart);

// Props
const props = defineProps({
  periods: { type: Array, default: () => [] },
  granularity: { type: String, default: 'MONTH' }
});

// Variables
const { sortKey, sortDir, toggleSort, sortedRows: sortedPeriods } = useSortable({
  key: 'stats-period-evolution',
  rows: () => props.periods,
  columns: {
    period: {}, income: { defaultDir: 'desc' },
    expense: { defaultDir: 'desc' }, net: { defaultDir: 'desc' }
  },
  defaultSort: { key: 'period', dir: 'asc' }
});
const tableColumns = computed(() => [
  { key: 'period', label: t('Período'), cellClass: 'py-2 pr-3' },
  { key: 'income', label: t('Entradas'), cellClass: 'py-2 pr-3 tabular-nums' },
  { key: 'expense', label: t('Despesas'), cellClass: 'py-2 pr-3 tabular-nums' },
  { key: 'net', label: t('Balanço Líquido'), cellClass: 'py-2 tabular-nums' }
]);
const canvasRef = ref(null);
let chartInstance = null;

// Helper Methods
function formatPeriodLabel(period) {
  if (props.granularity === 'MONTH' && period.includes('-')) {
    const monthIndex = Number(period.split('-')[1]) - 1;
    return new Intl.DateTimeFormat(intlLocale.value, { month: 'short' }).format(new Date(2000, monthIndex, 1));
  }
  return period;
}

const formatEuroTooltip = formatEuros; // mascarado com privacidade ligada

function destroyChart() {
  if (chartInstance) {
    chartInstance.destroy();
    chartInstance = null;
  }
}

async function renderChart() {
  applyChartTheme(Chart);
  await nextTick();
  destroyChart();
  if (!canvasRef.value || props.periods.length === 0) return;

  chartInstance = new Chart(canvasRef.value, {
    type: 'bar',
    data: {
      labels: props.periods.map((p) => formatPeriodLabel(p.period)),
      datasets: [
        {
          label: t('Poupança Líquida'),
          type: 'line',
          data: props.periods.map((p) => Number((p.net / 100).toFixed(2))),
          borderColor: tokenColor('accent'),
          backgroundColor: tokenColor('accent'),
          borderWidth: 2,
          tension: 0.25,
          pointRadius: 3,
          order: 0
        },
        {
          label: t('Entradas'),
          data: props.periods.map((p) => Number((p.income / 100).toFixed(2))),
          backgroundColor: tokenColor('positive'),
          borderRadius: 5,
          order: 1
        },
        {
          label: t('Despesas'),
          data: props.periods.map((p) => Number((p.expense / 100).toFixed(2))),
          backgroundColor: tokenColor('negative'),
          borderRadius: 5,
          order: 2
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom' },
        tooltip: {
          enabled: !privacyMasked.value,
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: ${formatEuroTooltip(ctx.raw)}`
          }
        }
      },
      scales: {
        y: { beginAtZero: true, ticks: { callback: (v) => (privacyMasked.value ? PRIVACY_MASK : v) } }
      }
    }
  });
}

// Lifecycle
let stopThemeWatch = null;
onMounted(() => { renderChart(); stopThemeWatch = onChartThemeChange(renderChart); });
watch(() => [props.periods, props.granularity, locale.value, privacyMasked.value], renderChart, { deep: true });
onBeforeUnmount(() => { destroyChart(); stopThemeWatch?.(); });
</script>

<template>
  <div>
  <div class="h-80 relative">
    <p v-if="periods.length === 0" class="text-sm text-muted text-center pt-28">
{{ t('Sem dados para este período.') }} </p>
    <canvas role="img" :aria-label="t('Gráfico de evolução por período')" v-show="periods.length > 0" ref="canvasRef" />
  </div>
  <details v-if="periods.length" class="mt-2">
    <summary class="cursor-pointer py-2 text-sm font-medium text-ink">{{ t('Ver dados em tabela') }}</summary>
    <UiDataTable plain :columns="tableColumns" :rows="sortedPeriods"
      :row-key="(p) => p.period" :row-class="() => 'border-t border-line'">
      <template v-for="column in tableColumns" :key="column.key" #[`head-${column.key}`]>
        <SortableTh class="py-2 pr-3" :column="column.key" :label="column.label"
          :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
      </template>
      <template #cell-period="{ row: p }">{{ formatPeriodLabel(p.period) }}</template>
      <template #cell-income="{ row: p }">{{ formatEuroTooltip(p.income / 100) }}</template>
      <template #cell-expense="{ row: p }">{{ formatEuroTooltip(p.expense / 100) }}</template>
      <template #cell-net="{ row: p }">{{ formatEuroTooltip(p.net / 100) }}</template>
    </UiDataTable>
  </details>
  </div>
</template>