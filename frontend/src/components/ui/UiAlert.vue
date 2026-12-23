<script setup>
// Alerta inline: variant error|success|warning|info; role certo por variante.
import { computed } from 'vue';
const props = defineProps({ variant: { type: String, default: 'info' } });
const role = computed(() => props.variant === 'error' ? 'alert' : 'status');
</script>
<template><div v-if="$slots.default" :class="`alert alert-${variant}`" :role="role"><slot /></div></template>
