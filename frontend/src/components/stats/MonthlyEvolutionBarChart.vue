<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t, intlLocale, locale } = useI18n();
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Chart, registerables } from 'chart.js';
import { applyChartTheme, onChartThemeChange, tokenColor } from '../../utils/chartTheme.js';
import { formatCents } from '../../utils/formatters.js';
import SortableTh from '../SortableTh.vue';
import { useSortable } from '../../composables/useSortable.js';

Chart.register(...registerables);
applyChartTheme(Chart);

// Props
const props = defineProps({
  months: { type: Array, default: () => [] }
});

// Variables
const canvasRef = ref(null);
let chartInstance = null;

// Helper Methods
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
  if (!canvasRef.value || props.months.length === 0) return;

  chartInstance = new Chart(canvasRef.value, {
    type: 'bar',
    data: {
      labels: props.months.map((m) => m.month),
      datasets: [
        {
          label: t('Receitas'),
          data: props.months.map((m) => Number((m.income / 100).toFixed(2))),
          backgroundColor: '#059669',
          borderRadius: 6
        },
        {
          label: t('Despesas'),
          data: props.months.map((m) => Number((m.expense / 100).toFixed(2))),
          backgroundColor: '#E11D48',
          borderRadius: 6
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

const { sortKey, sortDir, toggleSort, sortedRows: sortedMonths } = useSortable({
  key: 'monthly-evolution-table',
  rows: () => props.months,
  columns: { month: {}, income: { defaultDir: 'desc' }, expense: { defaultDir: 'desc' } },
  defaultSort: { key: 'month', dir: 'asc' }
});

// Lifecycle
let stopThemeWatch = null;
onMounted(() => { renderChart(); stopThemeWatch = onChartThemeChange(renderChart); });
watch(() => [props.months, locale.value], renderChart, { deep: true });
onBeforeUnmount(() => { destroyChart(); stopThemeWatch?.(); });
</script>

<template>
  <div>
    <div class="h-72 relative">
      <p v-if="months.length === 0" class="text-sm text-muted text-center pt-24">
  {{ t('Sem dados mensais para este período.') }} </p>
      <canvas role="img" :aria-label="t('Gráfico de barras de receitas e despesas por mês')" v-show="months.length > 0" ref="canvasRef" />
    </div>
    <!-- Alternativa em tabela (leitor de ecrã/teclado), ordenável. -->
    <details v-if="months.length > 0" class="mt-3">
      <summary class="cursor-pointer text-sm font-medium text-accent">{{ t('Ver dados em tabela') }}</summary>
      <div class="overflow-x-auto">
        <table class="mt-2 w-full text-left text-sm">
          <thead>
            <tr>
              <SortableTh class="py-2 pr-3" column="month" :label="t('Mês')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="py-2 pr-3" column="income" align="right" :label="t('Receitas')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="py-2" column="expense" align="right" :label="t('Despesas')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr v-for="m in sortedMonths" :key="m.month">
              <td class="py-2 pr-3 text-ink">{{ m.month }}</td>
              <td class="py-2 pr-3 text-right text-ink-2">{{ formatCents(m.income) }}</td>
              <td class="py-2 text-right text-ink-2">{{ formatCents(m.expense) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  </div>
</template>