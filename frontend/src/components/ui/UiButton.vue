<script setup>
// Botão do design system: variant primary|secondary|danger|ghost, loading.
defineProps({
  variant: { type: String, default: 'secondary' },
  type: { type: String, default: 'button' },
  disabled: { type: Boolean, default: false },
  loading: { type: Boolean, default: false }
});
</script>
<template>
  <button :type="type" :disabled="disabled || loading" :aria-busy="loading || undefined"
    :class="{ primary: 'btn-primary', secondary: 'btn-secondary', danger: 'btn-danger', ghost: 'btn-ghost' }[variant] || 'btn-secondary'">
    <span v-if="loading" class="spinner" aria-hidden="true"></span>
    <slot />
  </button>
</template>
