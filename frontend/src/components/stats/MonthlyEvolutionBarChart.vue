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
  await nextTick();
  destroyChart();
  if (!canvasRef.value || props.months.length === 0) return;

  chartInstance = new Chart(canvasRef.value, {
    type: 'bar',
    data: {
      labels: props.months.map((m) => m.month),
      datasets: [
        {
          label: 'Receitas',
          data: props.months.map((m) => Number((m.income / 100).toFixed(2))),
          backgroundColor: '#059669',
          borderRadius: 6
        },
        {
          label: 'Despesas',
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

// Lifecycle
onMounted(renderChart);
watch(() => [props.months, locale.value], renderChart, { deep: true });
onBeforeUnmount(destroyChart);
</script>

<template>
  <div class="h-72 relative">
    <p v-if="months.length === 0" class="text-sm text-muted text-center pt-24">
{{ t('Sem dados mensais para este período.') }} </p>
    <canvas role="img" :aria-label="t('Gráfico de barras de receitas e despesas por mês')" v-show="months.length > 0" ref="canvasRef" />
  </div>
</template>