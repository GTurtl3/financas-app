<script setup>
// Comparação por período em UiDataTable; clique na linha filtra categorias.
// Imports
import { computed } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { formatCents, formatLocaleNumber } from '../../utils/formatters.js';
import { useSortable } from '../../composables/useSortable.js';
import SortableTh from '../SortableTh.vue';
import UiButton from '../ui/UiButton.vue';
import UiCard from '../ui/UiCard.vue';
import UiDataTable from '../ui/UiDataTable.vue';
import UiEmptyState from '../ui/UiEmptyState.vue';
const { t, intlLocale } = useI18n();

// Props & Emits
const props = defineProps({
  periods: { type: Array, default: () => [] },
  granularity: { type: String, default: 'MONTH' },
  selectedPeriod: { type: String, default: null }
});
const emit = defineEmits(['select-period']);

// Variables
const { sortKey, sortDir, toggleSort, sortedRows: sortedPeriods } = useSortable({
  key: 'stats-period-comparison',
  rows: () => props.periods,
  columns: {
    period: {}, income: { defaultDir: 'desc' }, expense: { defaultDir: 'desc' },
    net: { defaultDir: 'desc' }, savings_rate: { defaultDir: 'desc' },
    transaction_count: { defaultDir: 'desc' }
  },
  defaultSort: { key: 'period', dir: 'asc' }
});
const columns = computed(() => [
  { key: 'period', label: t('Período'), cellClass: 'px-4 py-2.5 font-medium text-ink' },
  { key: 'income', label: t('Entradas'), align: 'right', cellClass: 'px-4 py-2.5 text-positive font-medium' },
  { key: 'expense', label: t('Despesas'), align: 'right', cellClass: 'px-4 py-2.5 text-negative font-medium' },
  { key: 'net', label: t('Saldo Líquido'), align: 'right', cellClass: 'px-4 py-2.5 font-bold' },
  { key: 'savings_rate', label: t('Poupança'), align: 'right', cellClass: 'px-4 py-2.5 text-ink-2' },
  { key: 'transaction_count', label: t('Mov.'), align: 'right', cellClass: 'px-4 py-2.5 text-xs text-muted' }
]);

// Helper Methods
function formatPeriodDisplay(period) {
  if (props.granularity === 'MONTH' && period.includes('-')) {
    const [year, monthStr] = period.split('-');
    const monthName = new Intl.DateTimeFormat(intlLocale.value, { month: 'long' }).format(new Date(Number(year), Number(monthStr) - 1, 1));
    return `${monthName} ${year}`;
  }
  return t('Ano {0}', [period]);
}

function handleRowClick(item) {
  if (item.transaction_count === 0) return;
  emit('select-period', item.period);
}
function rowClass(item) {
  return [
    'transition-colors',
    item.transaction_count > 0 ? 'cursor-pointer hover:bg-surface-2' : 'text-muted',
    props.selectedPeriod === item.period ? 'bg-accent-soft hover:bg-accent-soft' : ''
  ];
}
function periodLabel(item) {
  if (item.transaction_count === 0) return t('{0}: sem movimentos', [formatPeriodDisplay(item.period)]);
  return props.selectedPeriod === item.period
    ? t('Limpar filtro de {0}', [formatPeriodDisplay(item.period)])
    : t('Filtrar categorias por {0}', [formatPeriodDisplay(item.period)]);
}
</script>

<template>
  <UiCard :padded="false" class="overflow-hidden">
    <div class="px-5 py-4 border-b border-line flex items-center justify-between">
      <div>
        <h2 class="text-base font-semibold text-ink">
          {{ t('Comparação') }} {{ granularity === 'MONTH' ? t('Mensal') : t('Anual') }}
        </h2>
        <p class="text-xs text-muted">
          {{ t('Clica numa linha com movimentos para filtrar as Despesas por Categoria.') }}
        </p>
      </div>
    </div>

    <UiEmptyState v-if="periods.length === 0" class="m-4"
      :title="t('Sem períodos com movimentos registados.')" />
    <UiDataTable v-else :framed="false" :columns="columns" :rows="sortedPeriods"
      :row-key="(item) => item.period" :row-class="rowClass"
      :caption="t('Comparação')" @row-click="handleRowClick">
      <template v-for="column in columns" :key="column.key" #[`head-${column.key}`]>
        <SortableTh class="px-4 py-2.5" :column="column.key" :label="column.label"
          :align="column.align || 'left'" :active-key="sortKey" :direction="sortDir"
          @sort="toggleSort" />
      </template>
      <template #cell-period="{ row: item }">
        <UiButton variant="ghost" class="min-h-11 px-0 text-left font-medium text-ink underline-offset-2 hover:bg-transparent hover:underline"
          :disabled="item.transaction_count === 0"
          :aria-pressed="selectedPeriod === item.period" :aria-label="periodLabel(item)"
          @click.stop="handleRowClick(item)">
          {{ formatPeriodDisplay(item.period) }}
          <span v-if="selectedPeriod === item.period" class="ml-1 text-xs font-semibold text-accent">{{ t('(filtro ativo)') }}</span>
        </UiButton>
      </template>
      <template #cell-income="{ row: item }">{{ formatCents(item.income) }}</template>
      <template #cell-expense="{ row: item }">{{ formatCents(item.expense) }}</template>
      <template #cell-net="{ row: item }">
        <span :class="item.net >= 0 ? 'text-ink' : 'text-negative'">{{ formatCents(item.net) }}</span>
      </template>
      <template #cell-savings_rate="{ row: item }">
        {{ item.savings_rate !== null ? `${formatLocaleNumber(item.savings_rate, 1)}%` : '—' }}
      </template>
      <template #cell-transaction_count="{ row: item }">{{ item.transaction_count }}</template>
    </UiDataTable>
  </UiCard>
</template>
