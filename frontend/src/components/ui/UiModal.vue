<script setup>
// Modal do design system: focus trap/Escape/scroll-lock/retorno do foco via
// useModalFocus. size sm|md|lg|2xl|xl (2xl = max-w-4xl; wide = xl, retrocompatível). busy:
// aria-busy, botão fechar desativado e Escape ignorado (submit em curso).
// Slot #header (recebe titleId) substitui título/descrição mantendo o ✕.
import { computed } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { useModalFocus } from '../../composables/useModalFocus.js';
import UiButton from './UiButton.vue';
const { t } = useI18n();
const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  size: { type: String, default: 'md' },
  wide: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  panelClass: { type: String, default: '' }
});
const emit = defineEmits(['close']);
function requestClose() {
  if (!props.busy) emit('close');
}
const { dialogRef, titleId } = useModalFocus(() => props.open, requestClose);
const sizeClass = computed(() => props.wide
  ? 'max-w-5xl'
  : { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-xl', '2xl': 'max-w-4xl', xl: 'max-w-5xl' }[props.size] || 'max-w-lg');
</script>
<template>
  <div v-if="open" class="modal-overlay">
    <div ref="dialogRef" tabindex="-1" role="dialog" aria-modal="true" :aria-busy="busy || undefined"
      :aria-labelledby="titleId" class="modal-panel" :class="[sizeClass, panelClass]">
      <div class="flex items-start justify-between gap-4">
        <div class="min-w-0">
          <slot name="header" :title-id="titleId">
            <h2 :id="titleId" class="text-lg font-bold text-ink">{{ title }}</h2>
            <p v-if="description" class="mt-0.5 text-xs text-muted">{{ description }}</p>
          </slot>
        </div>
        <UiButton variant="icon" class="-mr-2 -mt-2 shrink-0 text-lg leading-none"
          :aria-label="t('Fechar')" :disabled="busy" @click="requestClose">✕</UiButton>
      </div>
      <div class="mt-4"><slot /></div>
      <div v-if="$slots.footer" class="mt-5 flex flex-wrap justify-end gap-2"><slot name="footer" /></div>
    </div>
  </div>
</template>
