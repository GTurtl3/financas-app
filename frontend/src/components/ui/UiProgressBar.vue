<script setup>
// Barra de progresso do design system: anima só transform (scaleX),
// nunca width — sem reflow, 60fps. Ver docs/design-system.pt.md.
import { computed } from 'vue';

const props = defineProps({
  value: { type: Number, default: 0 }, // 0-100
  label: { type: String, default: '' }
});
const ratio = computed(() => Math.min(1, Math.max(0, (Number(props.value) || 0) / 100)));
</script>

<template>
  <div class="h-2 overflow-hidden rounded-full bg-surface-3" role="progressbar"
    :aria-label="label || undefined" aria-valuemin="0" aria-valuemax="100"
    :aria-valuenow="Math.round(ratio * 100)">
    <div class="progress-fill h-full w-full origin-left rounded-full bg-primary"
      :style="{ transform: `scaleX(${ratio})` }" />
  </div>
</template>
