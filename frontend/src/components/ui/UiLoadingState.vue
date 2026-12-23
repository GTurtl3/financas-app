<script setup>
defineProps({ label: { type: String, default: '' }, rows: { type: Number, default: 3 } });
</script>
<template>
  <div role="status" aria-live="polite" class="space-y-2 p-4">
    <span class="sr-only">{{ label }}</span>
    <div v-for="n in rows" :key="n" class="skeleton h-4" :style="{ width: `${90 - n * 12}%` }" aria-hidden="true"></div>
    <p v-if="label" class="text-sm text-muted">{{ label }}</p>
  </div>
</template>
