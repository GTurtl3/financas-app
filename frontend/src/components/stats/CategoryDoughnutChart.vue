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
import { formatEuros, maskSensitiveText } from '../../utils/formatters.js';
import { usePrivacyMode } from '../../composables/usePrivacyMode.ts';
const { privacyMasked } = usePrivacyMode();

applyChartTheme(Chart);

// Props
const props = defineProps({
  categories: { type: Array, default: () => [] }
});

// Variables
const { sortKey, sortDir, toggleSort, sortedRows: sortedCategories } = useSortable({
  key: 'stats-category-doughnut',
  rows: () => props.categories,
  columns: { category_name: {}, total_amount: { defaultDir: 'desc' } },
  defaultSort: { key: 'total_amount', dir: 'desc' }
});
const tableColumns = computed(() => [
  { key: 'category_name', label: t('Categoria'), cellClass: 'py-2 pr-3' },
  { key: 'total_amount', label: t('Valor'), align: 'right', cellClass: 'py-2 tabular-nums' }
]);
const canvasRef = ref(null);
let chartInstance = null;

// Helper Methods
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
  if (!canvasRef.value || props.categories.length === 0) return;

  chartInstance = new Chart(canvasRef.value, {
    type: 'doughnut',
    data: {
      labels: props.categories.map((c) => maskSensitiveText(c.category_name)),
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
          enabled: !privacyMasked.value,
          callbacks: {
            label: (ctx) => `${ctx.label}: ${formatEuroTooltip(ctx.raw)}`
          }
        }
      }
    }
  });
}

// Lifecycle
let stopThemeWatch = null;
onMounted(() => { renderChart(); stopThemeWatch = onChartThemeChange(renderChart); });
watch(() => [props.categories, locale.value, privacyMasked.value], renderChart, { deep: true });
onBeforeUnmount(() => { destroyChart(); stopThemeWatch?.(); });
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
    <UiDataTable plain :columns="tableColumns" :rows="sortedCategories"
      :row-key="(c) => c.category_name" :row-class="() => 'border-t border-line'">
      <template v-for="column in tableColumns" :key="column.key" #[`head-${column.key}`]>
        <SortableTh class="py-2 pr-3" :column="column.key" :label="column.label"
          :align="column.align || 'left'" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
      </template>
      <template #cell-category_name="{ row: c }">{{ maskSensitiveText(c.category_name) }}</template>
      <template #cell-total_amount="{ row: c }">{{ formatEuroTooltip(c.total_amount / 100) }}</template>
    </UiDataTable>
  </details>
  </div>
</template>