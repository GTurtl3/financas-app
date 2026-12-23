<script setup>
// Badge: variant neutral|positive|negative|warning|info|accent.
defineProps({ variant: { type: String, default: 'neutral' } });
</script>
<template><span :class="`badge badge-${variant}`"><slot /></span></template>
