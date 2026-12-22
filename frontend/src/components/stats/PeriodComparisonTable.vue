<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t, intlLocale, locale } = useI18n();
import { formatCents, formatLocaleNumber } from '../../utils/formatters.js';
import SortableTh from '../SortableTh.vue';
import { useSortable } from '../../composables/useSortable.js';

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
</script>

<template>
  <div class="bg-surface rounded-xl border border-line shadow-sm overflow-hidden">
    <div class="px-5 py-4 border-b border-line flex items-center justify-between">
      <div>
        <h2 class="text-base font-semibold text-ink">
{{ t('Comparação') }} {{ granularity === 'MONTH' ? t('Mensal') : t('Anual') }}
        </h2>
        <p class="text-xs text-muted">
{{ t('Clica numa linha com movimentos para filtrar as Despesas por Categoria.') }} </p>
      </div>
    </div>

    <div v-if="periods.length === 0" class="p-6 text-sm text-muted text-center">
{{ t('Sem períodos com movimentos registados.') }} </div>

    <div v-else class="overflow-x-auto">
      <table class="w-full text-left text-sm">
        <thead class="bg-surface-2 border-b border-line text-xs uppercase text-muted">
          <tr>
            <SortableTh class="px-4 py-2.5" column="period" :label="t('Período')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
            <SortableTh class="px-4 py-2.5" column="income" align="right" :label="t('Receitas')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
            <SortableTh class="px-4 py-2.5" column="expense" align="right" :label="t('Despesas')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
            <SortableTh class="px-4 py-2.5" column="net" align="right" :label="t('Saldo Líquido')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
            <SortableTh class="px-4 py-2.5" column="savings_rate" align="right" :label="t('Poupança')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
            <SortableTh class="px-4 py-2.5" column="transaction_count" align="right" :label="t('Mov.')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
          </tr>
        </thead>
        <tbody class="divide-y divide-line">
          <tr
            v-for="item in sortedPeriods"
            :key="item.period"
            class="transition-colors"
            :class="[
              item.transaction_count > 0 ? 'cursor-pointer hover:bg-surface-2' : 'text-muted',
              selectedPeriod === item.period ? 'bg-accent-soft hover:bg-accent-soft' : ''
            ]"
            @click="handleRowClick(item)"
          >
            <td class="px-4 py-2.5 font-medium text-ink">
              <button
                type="button"
                class="min-h-11 text-left font-medium text-ink underline-offset-2 hover:underline"
                :disabled="item.transaction_count === 0"
                :aria-pressed="selectedPeriod === item.period"
                :aria-label="item.transaction_count === 0
                  ? t('{0}: sem movimentos', [formatPeriodDisplay(item.period)])
                  : selectedPeriod === item.period
                    ? t('Limpar filtro de {0}', [formatPeriodDisplay(item.period)])
                    : t('Filtrar categorias por {0}', [formatPeriodDisplay(item.period)])"
                @click.stop="handleRowClick(item)"
              >
                {{ formatPeriodDisplay(item.period) }}
                <span v-if="selectedPeriod === item.period" class="ml-1 text-xs font-semibold text-accent">{{ t('(filtro ativo)') }}</span>
              </button>
            </td>
            <td class="px-4 py-2.5 text-right text-positive font-medium">
              {{ formatCents(item.income) }}
            </td>
            <td class="px-4 py-2.5 text-right text-negative font-medium">
              {{ formatCents(item.expense) }}
            </td>
            <td
              class="px-4 py-2.5 text-right font-bold"
              :class="item.net >= 0 ? 'text-ink' : 'text-negative'"
            >
              {{ formatCents(item.net) }}
            </td>
            <td class="px-4 py-2.5 text-right text-ink-2">
              {{ item.savings_rate !== null ? `${formatLocaleNumber(item.savings_rate, 1)}%` : '—' }}
            </td>
            <td class="px-4 py-2.5 text-right text-xs text-muted">
              {{ item.transaction_count }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>