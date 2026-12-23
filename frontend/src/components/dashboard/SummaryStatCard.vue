<script setup>
// Compatibilidade: o cartão de métrica vive no design system (UiMetricCard).
import UiMetricCard from '../ui/UiMetricCard.vue';
defineProps({
  title: { type: String, required: true },
  value: { type: String, required: true },
  subtitle: { type: String, default: '' },
  tone: { type: String, default: 'neutral' }
});
</script>

<template>
  <UiMetricCard :title="title" :value="value" :subtitle="subtitle" :tone="tone" />
</template>
