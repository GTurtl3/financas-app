<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t, intlLocale, locale } = useI18n();
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Chart, registerables } from 'chart.js';
import { applyChartTheme, onChartThemeChange, tokenColor } from '../../utils/chartTheme.js';
import SortableTh from '../SortableTh.vue';
import { useSortable } from '../../composables/useSortable.js';

Chart.register(...registerables);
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

function formatEuroTooltip(value) {
  return new Intl.NumberFormat(intlLocale.value, { style: 'currency', currency: 'EUR' }).format(value);
}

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
          borderColor: '#6366F1',
          backgroundColor: '#6366F1',
          borderWidth: 2,
          tension: 0.25,
          pointRadius: 3,
          order: 0
        },
        {
          label: t('Receitas'),
          data: props.periods.map((p) => Number((p.income / 100).toFixed(2))),
          backgroundColor: '#059669',
          borderRadius: 5,
          order: 1
        },
        {
          label: t('Despesas'),
          data: props.periods.map((p) => Number((p.expense / 100).toFixed(2))),
          backgroundColor: '#E11D48',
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
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: ${formatEuroTooltip(ctx.raw)}`
          }
        }
      },
      scales: {
        y: { beginAtZero: true }
      }
    }
  });
}

// Lifecycle
let stopThemeWatch = null;
onMounted(() => { renderChart(); stopThemeWatch = onChartThemeChange(renderChart); });
watch(() => [props.periods, props.granularity, locale.value], renderChart, { deep: true });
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
    <div class="overflow-x-auto"><table class="w-full text-left text-sm">
      <thead><tr><SortableTh class="py-2 pr-3" column="period" :label="t('Período')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /><SortableTh class="py-2 pr-3" column="income" :label="t('Receitas')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /><SortableTh class="py-2 pr-3" column="expense" :label="t('Despesas')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /><SortableTh class="py-2" column="net" :label="t('Balanço Líquido')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></tr></thead>
      <tbody><tr v-for="p in sortedPeriods" :key="p.period" class="border-t border-line"><td class="py-2 pr-3">{{ formatPeriodLabel(p.period) }}</td><td class="py-2 pr-3 tabular-nums">{{ formatEuroTooltip(p.income / 100) }}</td><td class="py-2 pr-3 tabular-nums">{{ formatEuroTooltip(p.expense / 100) }}</td><td class="py-2 tabular-nums">{{ formatEuroTooltip(p.net / 100) }}</td></tr></tbody>
    </table></div>
  </details>
  </div>
</template>