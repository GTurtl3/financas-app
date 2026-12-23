<script setup>
// Barra de lote uniforme: selecionar todas/nenhuma/limiares + ações (slot).
// thresholds: [{ value, label, count }] — limiares adaptáveis por lista.
import { useI18n } from '../../i18n/index.js';
import UiButton from './UiButton.vue';
const { t } = useI18n();
defineProps({
  total: { type: Number, required: true },
  selectedCount: { type: Number, default: 0 },
  thresholds: { type: Array, default: () => [] },
  busy: { type: Boolean, default: false }
});
defineEmits(['select-all', 'select-none', 'select-threshold']);
</script>
<template>
  <div class="batch-toolbar" role="group" :aria-label="t('Selecionar em lote')">
    <UiButton :disabled="busy || total === 0" @click="$emit('select-all')">{{ t('Selecionar todas ({0})', [total]) }}</UiButton>
    <UiButton :disabled="busy || selectedCount === 0" @click="$emit('select-none')">{{ t('Selecionar nenhuma') }}</UiButton>
    <UiButton v-for="threshold in thresholds" :key="threshold.value"
      :disabled="busy || threshold.count === 0" @click="$emit('select-threshold', threshold.value)">
      {{ threshold.label }} ({{ threshold.count }})
    </UiButton>
    <span class="text-sm text-muted" role="status">{{ t('{0} selecionados', [selectedCount]) }}</span>
    <slot />
  </div>
</template>
