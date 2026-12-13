<script setup>
// Imports
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Chart, registerables } from 'chart.js';

Chart.register(...registerables);

// Props
const props = defineProps({
  months: { type: Array, default: () => [] }
});

// Variables
const canvasRef = ref(null);
let chartInstance = null;

// Helper Methods
function formatEuroTooltip(value) {
  return new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR' }).format(value);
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
          backgroundColor: '#10B981',
          borderRadius: 6
        },
        {
          label: 'Despesas',
          data: props.months.map((m) => Number((m.expense / 100).toFixed(2))),
          backgroundColor: '#F43F5E',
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
watch(() => props.months, renderChart, { deep: true });
onBeforeUnmount(destroyChart);
</script>

<template>
  <div class="h-72 relative">
    <p v-if="months.length === 0" class="text-sm text-slate-500 text-center pt-24">
      Sem dados mensais para este período.
    </p>
    <canvas v-show="months.length > 0" ref="canvasRef" />
  </div>
</template>