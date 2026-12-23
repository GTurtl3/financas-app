<script setup>
// Modal do design system: focus trap/Escape/scroll-lock via useModalFocus.
import { useModalFocus } from '../../composables/useModalFocus.js';
const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, required: true },
  wide: { type: Boolean, default: false }
});
const emit = defineEmits(['close']);
const { dialogRef, titleId } = useModalFocus(() => props.open, () => emit('close'));
</script>
<template>
  <div v-if="open" class="modal-overlay">
    <div ref="dialogRef" tabindex="-1" role="dialog" aria-modal="true" :aria-labelledby="titleId"
      class="modal-panel" :class="wide ? 'max-w-5xl' : 'max-w-lg'">
      <div class="flex items-start justify-between gap-4">
        <h2 :id="titleId" class="text-lg font-bold text-ink">{{ title }}</h2>
        <button type="button" class="btn-icon -mr-2 -mt-2" aria-label="✕" @click="emit('close')">✕</button>
      </div>
      <div class="mt-4"><slot /></div>
      <div v-if="$slots.footer" class="mt-5 flex flex-wrap justify-end gap-2"><slot name="footer" /></div>
    </div>
  </div>
</template>
