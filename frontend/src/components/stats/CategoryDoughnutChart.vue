<script setup>
// Imports
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Chart, registerables } from 'chart.js';

Chart.register(...registerables);

// Props
const props = defineProps({
  categories: { type: Array, default: () => [] }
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
          borderColor: '#ffffff'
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
watch(() => props.categories, renderChart, { deep: true });
onBeforeUnmount(destroyChart);
</script>

<template>
  <div class="h-72 relative">
    <p v-if="categories.length === 0" class="text-sm text-slate-500 text-center pt-24">
      Sem despesas registadas para este período.
    </p>
    <canvas v-show="categories.length > 0" ref="canvasRef" />
  </div>
</template>