<script setup>
// Estado de erro uniforme: alerta + botão tentar outra vez opcional.
// autofocus foca o erro quando a mensagem muda (como o ErrorSummary).
import UiAlert from './UiAlert.vue';
import UiButton from './UiButton.vue';
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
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
    <UiButton class="mt-2" @click="$emit('retry')">{{ retryLabel || t('Tentar outra vez') }}</UiButton>
  </UiAlert>
</template>
