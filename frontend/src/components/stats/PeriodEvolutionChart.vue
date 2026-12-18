<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t, intlLocale, locale } = useI18n();
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Chart, registerables } from 'chart.js';
import { applyChartTheme, tokenColor } from '../../utils/chartTheme.js';

Chart.register(...registerables);
applyChartTheme(Chart);

// Props
const props = defineProps({
  periods: { type: Array, default: () => [] },
  granularity: { type: String, default: 'MONTH' }
});

// Variables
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
          label: 'Receitas',
          data: props.periods.map((p) => Number((p.income / 100).toFixed(2))),
          backgroundColor: '#059669',
          borderRadius: 5,
          order: 1
        },
        {
          label: 'Despesas',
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
onMounted(renderChart);
watch(() => [props.periods, props.granularity, locale.value], renderChart, { deep: true });
onBeforeUnmount(destroyChart);
</script>

<template>
  <div class="h-80 relative">
    <p v-if="periods.length === 0" class="text-sm text-muted text-center pt-28">
{{ t('Sem dados para este período.') }} </p>
    <canvas role="img" :aria-label="t('Gráfico de evolução por período')" v-show="periods.length > 0" ref="canvasRef" />
  </div>
</template>