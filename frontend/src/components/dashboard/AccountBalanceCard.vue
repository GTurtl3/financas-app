<script setup>
// Imports
import { Landmark, Smartphone, Banknote } from 'lucide-vue-next';
import { formatCents } from '../../utils/formatters.js';

// Props
defineProps({
  account: { type: Object, required: true }
});

// Helper Methods
function resolveIcon(type) {
  if (type === 'REVOLUT') return Smartphone;
  if (type === 'CASH') return Banknote;
  return Landmark;
}
</script>

<template>
  <div class="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex items-center justify-between">
    <div class="flex items-center gap-3">
      <div class="w-10 h-10 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
        <component :is="resolveIcon(account.type)" class="w-5 h-5" />
      </div>
      <div>
        <p class="text-sm font-semibold text-slate-900">{{ account.name }}</p>
        <p class="text-xs text-slate-500">{{ account.type }}</p>
      </div>
    </div>

    <p
      class="text-base font-bold"
      :class="account.current_balance >= 0 ? 'text-slate-900' : 'text-rose-600'"
    >
      {{ formatCents(account.current_balance) }}
    </p>
  </div>
</template>