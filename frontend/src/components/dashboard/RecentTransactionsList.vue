<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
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
      <h2 class="text-base font-semibold text-ink">{{ t('Últimos Movimentos') }}</h2>
      <RouterLink to="/movimentos" class="text-xs font-semibold text-positive hover:underline">
{{ t('Ver todos →') }} </RouterLink>
    </div>

    <div v-if="transactions.length === 0" class="p-6 text-sm text-muted text-center">
{{ t('Ainda não existem movimentos registados.') }} </div>

    <div v-else class="divide-y divide-line">
      <div
        v-for="tx in transactions"
        :key="tx.id"
        class="px-4 sm:px-5 py-3 flex items-start justify-between gap-3 hover:bg-surface-2"
      >
        <div class="min-w-0 space-y-1">
          <p class="text-sm font-medium text-ink truncate">{{ tx.description }}</p>
          <div class="flex flex-wrap items-center gap-1.5 text-xs text-muted">
            <span>{{ formatDatePt(tx.date) }}</span>
            <span>·</span>
            <span>{{ tx.account_name }}</span>
            <span v-if="tx.person_name" class="px-2 py-0.5 rounded-full bg-accent-soft text-accent font-medium">
              {{ tx.person_name }}
            </span>
            <span v-if="tx.category_name" class="px-2 py-0.5 rounded-full bg-surface-2 text-ink-2 font-medium">
              {{ tx.category_name }}
            </span>
            <span
              class="px-2 py-0.5 rounded-full text-xs font-medium border"
              :class="getTransactionTypeMeta(tx.type).badgeClass"
            >
              {{ t(getTransactionTypeMeta(tx.type).label) }}
            </span>
            <span
              v-for="tag in (tx.tags || [])"
              :key="tag.id"
              class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-surface-2 text-ink-2 border border-line"
            >
              <span class="h-2 w-2 rounded-full" :style="{ backgroundColor: tag.color }" aria-hidden="true"></span>
              #{{ tag.name }}
            </span>
          </div>
        </div>

        <p
          class="text-sm font-semibold whitespace-nowrap tabular-nums"
          :class="tx.amount >= 0 ? 'text-positive' : 'text-ink'"
        >
          {{ formatSignedCents(tx.amount) }}
        </p>
      </div>
    </div>
  </div>
</template>