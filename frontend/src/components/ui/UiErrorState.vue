<script setup>
// Estado de erro uniforme: alerta + botão tentar outra vez opcional.
// autofocus foca o erro quando a mensagem muda (como o ErrorSummary).
import UiAlert from './UiAlert.vue';
import UiButton from './UiButton.vue';
defineProps({
  message: { type: String, required: true },
  retryLabel: { type: String, default: '' },
  autofocus: { type: Boolean, default: false }
});
defineEmits(['retry']);
</script>
<template>
  <UiAlert v-if="message" variant="error" :message="message" :autofocus="autofocus">
    <p>{{ message }}</p>
    <UiButton v-if="retryLabel" class="mt-2" @click="$emit('retry')">{{ retryLabel }}</UiButton>
  </UiAlert>
</template>
