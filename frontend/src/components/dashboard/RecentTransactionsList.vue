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
      <RouterLink to="/movimentos" class="text-xs font-semibold text-emerald-700 hover:underline">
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
        class="px-4 sm:px-5 py-3 flex items-start justify-between gap-3 hover:bg-slate-50"
      >
        <div class="min-w-0 space-y-1">
          <p class="text-sm font-medium text-slate-900 truncate">{{ tx.description }}</p>
          <div class="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
            <span>{{ formatDatePt(tx.date) }}</span>
            <span>·</span>
            <span>{{ tx.account_name }}</span>
            <span v-if="tx.person_name" class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 font-medium">
              {{ tx.person_name }}
            </span>
            <span v-if="tx.category_name" class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium">
              {{ tx.category_name }}
            </span>
            <span
              class="px-2 py-0.5 rounded-full text-[11px] font-medium border"
              :class="getTransactionTypeMeta(tx.type).badgeClass"
            >
              {{ getTransactionTypeMeta(tx.type).label }}
            </span>
            <span
              v-for="tag in (tx.tags || [])"
              :key="tag.id"
              class="px-2 py-0.5 rounded-full text-[11px] font-semibold text-white"
              :style="{ backgroundColor: tag.color }"
            >
              #{{ tag.name }}
            </span>
          </div>
        </div>

        <p
          class="text-sm font-bold whitespace-nowrap"
          :class="tx.amount >= 0 ? 'text-emerald-700' : 'text-slate-900'"
        >
          {{ formatCents(tx.amount) }}
        </p>
      </div>
    </div>
  </div>
</template>