<script setup>
// Props
defineProps({
  title: { type: String, required: true },
  value: { type: String, required: true },
  subtitle: { type: String, default: '' },
  tone: { type: String, default: 'neutral' }
});

// Helper Methods
function getValueClass(tone) {
  if (tone === 'positive') return 'text-emerald-600';
  if (tone === 'negative') return 'text-rose-600';
  if (tone === 'accent') return 'text-indigo-600';
  return 'text-slate-900';
}
</script>

<template>
  <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
    <p class="text-xs font-medium uppercase tracking-wider text-slate-500">{{ title }}</p>
    <p class="text-2xl font-bold mt-2" :class="getValueClass(tone)">{{ value }}</p>
    <p v-if="subtitle" class="text-xs text-slate-500 mt-1">{{ subtitle }}</p>
  </div>
</template>