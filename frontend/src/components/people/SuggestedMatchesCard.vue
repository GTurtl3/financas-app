<script setup>
// Imports
import { Sparkles, Link2 } from 'lucide-vue-next';
import { formatCents, formatDatePt } from '../../utils/formatters.js';

// Props & Emits
defineProps({
  suggestions: { type: Array, default: () => [] }
});
const emit = defineEmits(['accept']);
</script>

<template>
  <div v-if="suggestions.length > 0" class="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-3">
    <div class="flex items-center gap-2 text-sm font-semibold text-indigo-950">
      <Sparkles class="w-4 h-4 text-indigo-600" />
      Sugestões Automáticas nos Extratos ({{ suggestions.length }})
    </div>

    <div class="space-y-2">
      <div
        v-for="tx in suggestions"
        :key="tx.id"
        class="bg-white rounded-lg border border-indigo-100 p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
      >
        <div class="min-w-0">
          <div class="flex items-center gap-2 text-sm">
            <span class="font-medium text-slate-900 truncate">{{ tx.description }}</span>
            <span class="font-bold whitespace-nowrap" :class="tx.amount >= 0 ? 'text-emerald-600' : 'text-rose-600'">
              {{ formatCents(tx.amount) }}
            </span>
          </div>
          <p class="text-xs text-slate-500 mt-0.5">
            {{ formatDatePt(tx.date) }} · {{ tx.account_name }} · {{ tx.match_reasons.join(' · ') }}
          </p>
        </div>

        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 shrink-0"
          @click="emit('accept', tx)"
        >
          <Link2 class="w-3.5 h-3.5" />
          Associar Acerto
        </button>
      </div>
    </div>
  </div>
</template>