<script setup>
// Imports
import { RouterLink } from 'vue-router';
import { formatCents, formatSignedCents, formatDatePt, getTransactionTypeMeta } from '../../utils/formatters.js';

// Props
defineProps({
  transactions: { type: Array, default: () => [] }
});
</script>

<template>
  <div class="bg-surface rounded-xl border border-line shadow-sm overflow-hidden">
    <div class="px-5 py-4 border-b border-line flex items-center justify-between">
      <h2 class="text-base font-semibold text-ink">Últimos Movimentos</h2>
      <RouterLink to="/movimentos" class="text-xs font-medium text-positive hover:text-positive">
        Ver todos →
      </RouterLink>
    </div>

    <div v-if="transactions.length === 0" class="p-6 text-sm text-muted text-center">
      Ainda não existem movimentos registados.
    </div>

    <div v-else class="divide-y divide-line">
      <div
        v-for="tx in transactions"
        :key="tx.id"
        class="px-5 py-3 flex items-center justify-between gap-4 hover:bg-surface-2"
      >
        <div class="min-w-0">
          <p class="text-sm font-medium text-ink truncate">{{ tx.description }}</p>
          <div class="flex flex-wrap items-center gap-2 mt-1 text-xs text-muted">
            <span>{{ formatDatePt(tx.date) }}</span>
            <span>·</span>
            <span>{{ tx.account_name }}</span>
            <span
              v-if="tx.category_name"
              class="px-2 py-0.5 rounded-full text-xs font-medium bg-surface-2 text-ink-2"
            >
              {{ tx.category_name }}
            </span>
            <span
              class="px-2 py-0.5 rounded-full text-xs font-medium border"
              :class="getTransactionTypeMeta(tx.type).badgeClass"
            >
              {{ getTransactionTypeMeta(tx.type).label }}
            </span>
          </div>
        </div>

        <p
          class="text-sm font-semibold whitespace-nowrap"
          :class="tx.amount >= 0 ? 'text-positive' : 'text-ink'"
        >
          {{ formatSignedCents(tx.amount) }}
        </p>
      </div>
    </div>
  </div>
</template>