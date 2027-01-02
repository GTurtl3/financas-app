<script setup>
// Sugestão de regra automática após categorizar manualmente (Ui*).
import { ref, watch } from 'vue';
import { Sparkles, X } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
import UiAlert from '../ui/UiAlert.vue';
import UiButton from '../ui/UiButton.vue';
import UiInput from '../ui/UiInput.vue';
import { maskSensitiveText } from '../../utils/formatters.js';
const { t } = useI18n();

// Props & Emits
const props = defineProps({
  suggestion: { type: Object, default: null },
  saving: { type: Boolean, default: false }
});
const emit = defineEmits(['save', 'dismiss']);

// Variables
const editableKeyword = ref('');

// Main Logic
function handleSave() {
  const cleanKeyword = editableKeyword.value.trim();
  if (!cleanKeyword || !props.suggestion) return;
  emit('save', {
    keyword: cleanKeyword,
    categoryId: props.suggestion.categoryId,
    categoryName: props.suggestion.categoryName
  });
}

// Lifecycle
watch(() => props.suggestion, (nextVal) => {
  editableKeyword.value = nextVal?.keyword || '';
});
</script>

<template>
  <UiAlert v-if="suggestion" variant="success"
    class="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
    <div class="flex flex-wrap items-center gap-2 text-xs text-positive-strong">
      <Sparkles class="w-4 h-4 text-positive shrink-0" aria-hidden="true" />
      <span>{{ t('Criar regra automática:') }}</span>
      <UiInput v-model="editableKeyword" class="w-44" :aria-label="t('Criar regra automática:')"
        input-class="rounded-md border-positive-line px-2 py-1 text-xs font-semibold" />
      <span>→ <strong>{{ maskSensitiveText(suggestion.categoryName) }}</strong></span>
    </div>
    <div class="flex items-center gap-2 shrink-0">
      <UiButton variant="primary" class="px-3 py-1.5 text-xs" :disabled="saving || !editableKeyword.trim()"
        :loading="saving" @click="handleSave">
        {{ saving ? t('A aplicar...') : t('Guardar regra e aplicar aos semelhantes') }}
      </UiButton>
      <UiButton variant="icon" class="text-positive hover:text-positive-strong"
        :aria-label="t('Dispensar')" :title="t('Dispensar')" @click="emit('dismiss')">
        <X class="w-4 h-4" aria-hidden="true" />
      </UiButton>
    </div>
  </UiAlert>
</template>
