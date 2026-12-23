<script setup>
// Alerta inline: variant error|success|warning|info; role certo por
// variante (error=alert, resto=status). Texto via slot ou prop message.
// autofocus: foca o alerta quando aparece (resumo de erro de formulário).
import { computed, nextTick, ref, watch } from 'vue';
const props = defineProps({
  variant: { type: String, default: 'info' },
  message: { type: String, default: '' },
  autofocus: { type: Boolean, default: false }
});
const role = computed(() => props.variant === 'error' ? 'alert' : 'status');
const rootRef = ref(null);
watch(() => props.message, async (message) => {
  if (!props.autofocus || !message) return;
  await nextTick();
  rootRef.value?.focus({ preventScroll: false });
});
</script>
<template>
  <div v-if="$slots.default || message" ref="rootRef" :tabindex="autofocus ? -1 : undefined"
    :class="`alert alert-${variant}`" :role="role">
    <slot>{{ message }}</slot>
  </div>
</template>
