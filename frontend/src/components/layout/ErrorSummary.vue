<script setup>
// --- Imports ---
import { nextTick, ref, watch } from 'vue';

// --- Public API ---
const props = defineProps({
  message: { type: String, default: '' }
});

// --- Variables ---
const summary = ref(null);

// --- Main Logic ---
watch(() => props.message, async (message) => {
  if (!message) return;
  await nextTick();
  summary.value?.focus({ preventScroll: false });
});
</script>

<template>
  <div
    v-if="message"
    ref="summary"
    tabindex="-1"
    role="alert"
    class="rounded-xl border border-negative-line bg-negative-soft px-4 py-3 text-sm font-medium text-negative"
  >
    {{ message }}
  </div>
</template>
