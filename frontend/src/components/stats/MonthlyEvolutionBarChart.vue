<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t, intlLocale, locale } = useI18n();
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Chart } from '../../utils/chartSetup.js';
import { applyChartTheme, onChartThemeChange, tokenColor } from '../../utils/chartTheme.js';
import { formatCents, formatEuros } from '../../utils/formatters.js';
import { PRIVACY_MASK, usePrivacyMode } from '../../composables/usePrivacyMode.ts';
const { privacyMasked } = usePrivacyMode();
import SortableTh from '../SortableTh.vue';
import UiDataTable from '../ui/UiDataTable.vue';
import { useSortable } from '../../composables/useSortable.js';

applyChartTheme(Chart);

// Props
const props = defineProps({
  months: { type: Array, default: () => [] }
});

// Variables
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
  if (!canvasRef.value || props.months.length === 0) return;

  chartInstance = new Chart(canvasRef.value, {
    type: 'bar',
    data: {
      labels: props.months.map((m) => m.month),
      datasets: [
        {
          label: t('Entradas'),
          data: props.months.map((m) => Number((m.income / 100).toFixed(2))),
          backgroundColor: tokenColor('positive'),
          borderRadius: 6
        },
        {
          label: t('Despesas'),
          data: props.months.map((m) => Number((m.expense / 100).toFixed(2))),
          backgroundColor: tokenColor('negative'),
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

const { sortKey, sortDir, toggleSort, sortedRows: sortedMonths } = useSortable({
  key: 'monthly-evolution-table',
  rows: () => props.months,
  columns: { month: {}, income: { defaultDir: 'desc' }, expense: { defaultDir: 'desc' } },
  defaultSort: { key: 'month', dir: 'asc' }
});

const tableColumns = computed(() => [
  { key: 'month', label: t('Mês'), cellClass: 'py-2 pr-3 text-ink' },
  { key: 'income', label: t('Entradas'), align: 'right', cellClass: 'py-2 pr-3 text-ink-2' },
  { key: 'expense', label: t('Despesas'), align: 'right', cellClass: 'py-2 text-ink-2' }
]);

// Lifecycle
let stopThemeWatch = null;
onMounted(() => { renderChart(); stopThemeWatch = onChartThemeChange(renderChart); });
watch(() => [props.months, locale.value, privacyMasked.value], renderChart, { deep: true });
onBeforeUnmount(() => { destroyChart(); stopThemeWatch?.(); });
</script>

<template>
  <div>
    <div class="h-72 relative">
      <p v-if="months.length === 0" class="text-sm text-muted text-center pt-24">
  {{ t('Sem dados mensais para este período.') }} </p>
      <canvas role="img" :aria-label="t('Gráfico de barras de entradas e despesas por mês')" v-show="months.length > 0" ref="canvasRef" />
    </div>
    <!-- Alternativa em tabela (leitor de ecrã/teclado), ordenável. -->
    <details v-if="months.length > 0" class="mt-3">
      <summary class="cursor-pointer text-sm font-medium text-accent">{{ t('Ver dados em tabela') }}</summary>
      <UiDataTable plain class="mt-2" :columns="tableColumns" :rows="sortedMonths"
        :row-key="(m) => m.month">
        <template v-for="column in tableColumns" :key="column.key" #[`head-${column.key}`]>
          <SortableTh class="py-2 pr-3" :column="column.key" :label="column.label"
            :align="column.align || 'left'" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
        </template>
        <template #cell-month="{ row: m }">{{ m.month }}</template>
        <template #cell-income="{ row: m }">{{ formatCents(m.income) }}</template>
        <template #cell-expense="{ row: m }">{{ formatCents(m.expense) }}</template>
      </UiDataTable>
    </details>
  </div>
</template>