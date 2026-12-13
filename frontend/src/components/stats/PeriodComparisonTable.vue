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
  <div class="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
    <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
      <div>
        <h2 class="text-base font-semibold text-slate-900">
          Comparação {{ granularity === 'MONTH' ? 'Mensal' : 'Anual' }}
        </h2>
        <p class="text-xs text-slate-500">
          Clica numa linha com movimentos para filtrar as Despesas por Categoria.
        </p>
      </div>
    </div>

    <div v-if="periods.length === 0" class="p-6 text-sm text-slate-500 text-center">
      Sem períodos com movimentos registados.
    </div>

    <div v-else class="overflow-x-auto">
      <table class="w-full text-left text-sm">
        <thead class="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
          <tr>
            <th class="px-4 py-2.5">Período</th>
            <th class="px-4 py-2.5 text-right">Receitas</th>
            <th class="px-4 py-2.5 text-right">Despesas</th>
            <th class="px-4 py-2.5 text-right">Saldo Líquido</th>
            <th class="px-4 py-2.5 text-right">Poupança</th>
            <th class="px-4 py-2.5 text-right">Mov.</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr
            v-for="item in periods"
            :key="item.period"
            class="transition-colors"
            :class="[
              item.transaction_count > 0 ? 'cursor-pointer hover:bg-slate-50' : 'opacity-50',
              selectedPeriod === item.period ? 'bg-indigo-50 hover:bg-indigo-50' : ''
            ]"
            @click="handleRowClick(item)"
          >
            <td class="px-4 py-2.5 font-medium text-slate-900">
              {{ formatPeriodDisplay(item.period) }}
            </td>
            <td class="px-4 py-2.5 text-right text-emerald-600 font-medium">
              {{ formatCents(item.income) }}
            </td>
            <td class="px-4 py-2.5 text-right text-rose-600 font-medium">
              {{ formatCents(item.expense) }}
            </td>
            <td
              class="px-4 py-2.5 text-right font-bold"
              :class="item.net >= 0 ? 'text-slate-900' : 'text-rose-600'"
            >
              {{ formatCents(item.net) }}
            </td>
            <td class="px-4 py-2.5 text-right text-slate-600">
              {{ item.savings_rate !== null ? `${item.savings_rate}%` : '—' }}
            </td>
            <td class="px-4 py-2.5 text-right text-xs text-slate-500">
              {{ item.transaction_count }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>