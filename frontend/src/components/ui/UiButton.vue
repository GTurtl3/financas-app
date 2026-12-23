<script setup>
// Botão do design system: variant primary|secondary|danger|danger-outline|
// ghost|dark|icon, loading (spinner + aria-busy). Atributos extra
// (aria-label, aria-pressed, title, class) caem no <button> nativo, que já
// tem foco visível global e alvo ≥44px. Expõe focus() para atalhos.
import { ref } from 'vue';
defineProps({
  variant: { type: String, default: 'secondary' },
  type: { type: String, default: 'button' },
  disabled: { type: Boolean, default: false },
  loading: { type: Boolean, default: false }
});
const VARIANTS = {
  primary: 'btn-primary', secondary: 'btn-secondary', danger: 'btn-danger',
  'danger-outline': 'btn-danger-outline', ghost: 'btn-ghost',
  dark: 'btn-dark', icon: 'btn-icon'
};
const buttonRef = ref(null);
defineExpose({ focus: () => buttonRef.value?.focus() });
</script>
<template>
  <button ref="buttonRef" :type="type" :disabled="disabled || loading" :aria-busy="loading || undefined"
    :class="VARIANTS[variant] || 'btn-secondary'">
    <span v-if="loading" class="spinner" aria-hidden="true"></span>
    <slot />
  </button>
</template>
