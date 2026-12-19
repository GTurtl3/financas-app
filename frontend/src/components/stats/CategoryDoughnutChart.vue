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
  categories: { type: Array, default: () => [] }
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
  if (!canvasRef.value || props.categories.length === 0) return;

  chartInstance = new Chart(canvasRef.value, {
    type: 'doughnut',
    data: {
      labels: props.categories.map((c) => c.category_name),
      datasets: [
        {
          data: props.categories.map((c) => Number((c.total_amount / 100).toFixed(2))),
          backgroundColor: props.categories.map((c) => c.category_color || '#64748B'),
          borderWidth: 2,
          borderColor: tokenColor('surface')
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.label}: ${formatEuroTooltip(ctx.raw)}`
          }
        }
      }
    }
  });
}

// Lifecycle
onMounted(renderChart);
watch(() => [props.categories, locale.value], renderChart, { deep: true });
onBeforeUnmount(destroyChart);
</script>

<template>
  <div>
  <div class="h-72 relative">
    <p v-if="categories.length === 0" class="text-sm text-muted text-center pt-24">
{{ t('Sem despesas registadas para este período.') }} </p>
    <canvas role="img" :aria-label="t('Gráfico circular de despesas por categoria')" v-show="categories.length > 0" ref="canvasRef" />
  </div>
  <details v-if="categories.length" class="mt-2">
    <summary class="cursor-pointer py-2 text-sm font-medium text-ink">{{ t('Ver dados em tabela') }}</summary>
    <table class="w-full text-left text-sm">
      <thead><tr><th class="py-2 pr-3">{{ t('Categoria') }}</th><th class="py-2 text-right">{{ t('Valor') }}</th></tr></thead>
      <tbody><tr v-for="c in categories" :key="c.category_name" class="border-t border-line"><td class="py-2 pr-3">{{ c.category_name }}</td><td class="py-2 text-right tabular-nums">{{ formatEuroTooltip(c.total_amount / 100) }}</td></tr></tbody>
    </table>
  </details>
  </div>
</template>