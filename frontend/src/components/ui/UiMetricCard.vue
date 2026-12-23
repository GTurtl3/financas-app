<script setup>
// Cartão de métrica/KPI: título, valor (tabular), subtítulo com âmbito/
// período e tone neutral|positive|negative|accent. Slot para extra.
import UiCard from './UiCard.vue';
defineProps({
  title: { type: String, required: true },
  value: { type: String, required: true },
  subtitle: { type: String, default: '' },
  tone: { type: String, default: 'neutral' }
});
const TONES = {
  positive: 'text-positive', negative: 'text-negative',
  accent: 'text-accent', neutral: 'text-ink'
};
</script>
<template>
  <UiCard>
    <p class="text-xs font-medium uppercase tracking-wider text-muted">{{ title }}</p>
    <p class="mt-2 text-2xl font-bold tabular-nums tracking-tight" :class="TONES[tone] || TONES.neutral">{{ value }}</p>
    <p v-if="subtitle" class="mt-1 text-xs text-muted">{{ subtitle }}</p>
    <slot />
  </UiCard>
</template>
