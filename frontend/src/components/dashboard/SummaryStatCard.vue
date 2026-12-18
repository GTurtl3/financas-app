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
  if (tone === 'positive') return 'text-positive';
  if (tone === 'negative') return 'text-negative';
  if (tone === 'accent') return 'text-accent';
  return 'text-ink';
}
</script>

<template>
  <div class="bg-surface rounded-xl border border-line p-5 shadow-sm">
    <p class="text-xs font-medium uppercase tracking-wider text-muted">{{ title }}</p>
    <p class="text-2xl font-bold mt-2 tabular-nums tracking-tight" :class="getValueClass(tone)">{{ value }}</p>
    <p v-if="subtitle" class="text-xs text-muted mt-1">{{ subtitle }}</p>
  </div>
</template>