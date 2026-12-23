<script setup>
defineProps({ title: { type: String, required: true }, description: { type: String, default: '' } });
</script>
<template>
  <section class="empty-state">
    <h2 class="text-base font-semibold text-ink">{{ title }}</h2>
    <p v-if="description" class="mx-auto mt-1 max-w-md text-sm leading-6 text-muted">{{ description }}</p>
    <div v-if="$slots.actions" class="mt-4 flex flex-wrap justify-center gap-2"><slot name="actions" /></div>
  </section>
</template>
