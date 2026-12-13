<script setup>
// Imports
import { RouterLink } from 'vue-router';
import { formatCents, formatDatePt, getTransactionTypeMeta } from '../../utils/formatters.js';

// Props
defineProps({
  transactions: { type: Array, default: () => [] }
});
</script>

<template>
  <div class="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
    <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
      <h2 class="text-base font-semibold text-slate-900">Últimos Movimentos</h2>
      <RouterLink to="/movimentos" class="text-xs font-medium text-emerald-600 hover:text-emerald-700">
        Ver todos →
      </RouterLink>
    </div>

    <div v-if="transactions.length === 0" class="p-6 text-sm text-slate-500 text-center">
      Ainda não existem movimentos registados.
    </div>

    <div v-else class="divide-y divide-slate-100">
      <div
        v-for="tx in transactions"
        :key="tx.id"
        class="px-5 py-3 flex items-center justify-between gap-4 hover:bg-slate-50"
      >
        <div class="min-w-0">
          <p class="text-sm font-medium text-slate-900 truncate">{{ tx.description }}</p>
          <div class="flex flex-wrap items-center gap-2 mt-1 text-xs text-slate-500">
            <span>{{ formatDatePt(tx.date) }}</span>
            <span>·</span>
            <span>{{ tx.account_name }}</span>
            <span
              v-if="tx.category_name"
              class="px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700"
            >
              {{ tx.category_name }}
            </span>
            <span
              class="px-2 py-0.5 rounded-full text-[11px] font-medium border"
              :class="getTransactionTypeMeta(tx.type).badgeClass"
            >
              {{ getTransactionTypeMeta(tx.type).label }}
            </span>
          </div>
        </div>

        <p
          class="text-sm font-semibold whitespace-nowrap"
          :class="tx.amount >= 0 ? 'text-emerald-600' : 'text-slate-900'"
        >
          {{ formatCents(tx.amount) }}
        </p>
      </div>
    </div>
  </div>
</template>