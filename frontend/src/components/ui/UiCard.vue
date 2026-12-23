<script setup>
// Cartão: padding normal|compact|none via prop padded.
defineProps({ padded: { type: Boolean, default: true }, as: { type: String, default: 'section' } });
</script>
<template><component :is="as" class="card" :class="padded ? 'p-5' : ''"><slot /></component></template>
