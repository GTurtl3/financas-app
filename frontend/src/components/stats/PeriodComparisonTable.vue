<script setup>
// Imports
import { formatCents } from '../../utils/formatters.js';

// Props & Emits
const props = defineProps({
  periods: { type: Array, default: () => [] },
  granularity: { type: String, default: 'MONTH' },
  selectedPeriod: { type: String, default: null }
});
const emit = defineEmits(['select-period']);

// Variables
const MONTH_FULL_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

// Helper Methods
function formatPeriodDisplay(period) {
  if (props.granularity === 'MONTH' && period.includes('-')) {
    const [year, monthStr] = period.split('-');
    const monthName = MONTH_FULL_NAMES[Number(monthStr) - 1] || monthStr;
    return `${monthName} ${year}`;
  }
  return `Ano ${period}`;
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
          Comparação {{ granularity === 'MONTH' ? 'Mensal' : 'Anual' }}
        </h2>
        <p class="text-xs text-muted">
          Clica numa linha com movimentos para filtrar as Despesas por Categoria.
        </p>
      </div>
    </div>

    <div v-if="periods.length === 0" class="p-6 text-sm text-muted text-center">
      Sem períodos com movimentos registados.
    </div>

    <div v-else class="overflow-x-auto">
      <table class="w-full text-left text-sm">
        <thead class="bg-surface-2 border-b border-line text-xs uppercase text-muted">
          <tr>
            <th class="px-4 py-2.5">Período</th>
            <th class="px-4 py-2.5 text-right">Receitas</th>
            <th class="px-4 py-2.5 text-right">Despesas</th>
            <th class="px-4 py-2.5 text-right">Saldo Líquido</th>
            <th class="px-4 py-2.5 text-right">Poupança</th>
            <th class="px-4 py-2.5 text-right">Mov.</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-line">
          <tr
            v-for="item in periods"
            :key="item.period"
            class="transition-colors"
            :class="[
              item.transaction_count > 0 ? 'cursor-pointer hover:bg-surface-2' : 'opacity-50',
              selectedPeriod === item.period ? 'bg-accent-soft hover:bg-accent-soft' : ''
            ]"
            @click="handleRowClick(item)"
          >
            <td class="px-4 py-2.5 font-medium text-ink">
              {{ formatPeriodDisplay(item.period) }}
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
              {{ item.savings_rate !== null ? `${item.savings_rate}%` : '—' }}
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