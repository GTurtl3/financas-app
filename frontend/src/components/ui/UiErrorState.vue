<script setup>
import UiAlert from './UiAlert.vue';
import UiButton from './UiButton.vue';
defineProps({ message: { type: String, required: true }, retryLabel: { type: String, default: '' } });
defineEmits(['retry']);
</script>
<template>
  <UiAlert variant="error">
    <p>{{ message }}</p>
    <UiButton v-if="retryLabel" class="mt-2" @click="$emit('retry')">{{ retryLabel }}</UiButton>
  </UiAlert>
</template>
