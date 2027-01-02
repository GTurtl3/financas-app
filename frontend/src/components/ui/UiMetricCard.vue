<script setup>
// Cartão de métrica/KPI: título, valor (tabular), subtítulo com âmbito/
// período e tone neutral|positive|negative|accent. Slot para extra.
import UiCard from './UiCard.vue';
import { maskSensitiveText } from '../../utils/formatters.js';
defineProps({
  title: { type: String, required: true },
  value: { type: String, required: true },
  subtitle: { type: String, default: '' },
  tone: { type: String, default: 'neutral' },
  // Classes opcionais p/ migrar cartões existentes sem mudar o aspeto.
  titleClass: { type: String, default: '' },
  valueClass: { type: String, default: '' },
  subtitleClass: { type: String, default: '' },
  padded: { type: Boolean, default: true }
});
const TONES = {
  positive: 'text-positive', negative: 'text-negative',
  accent: 'text-accent', neutral: 'text-ink'
};
</script>
<template>
  <UiCard :padded="padded">
    <p class="text-xs font-medium uppercase tracking-wider text-muted" :class="titleClass">{{ title }}</p>
    <p class="mt-2 text-2xl font-bold tabular-nums tracking-tight" :class="[TONES[tone] || TONES.neutral, valueClass]">{{ maskSensitiveText(value) }}</p>
    <p v-if="subtitle" class="privacy-sensitive mt-1 text-xs text-muted" :class="subtitleClass">{{ maskSensitiveText(subtitle) }}</p>
    <slot />
  </UiCard>
</template>
