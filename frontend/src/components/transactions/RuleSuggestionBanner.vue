<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { ref, watch } from 'vue';
import { Sparkles, X } from 'lucide-vue-next';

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
  <div
    v-if="suggestion"
    class="rounded-xl border border-positive-line bg-positive-soft px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
  >
    <div class="flex flex-wrap items-center gap-2 text-xs text-positive-strong">
      <Sparkles class="w-4 h-4 text-positive shrink-0" />
      <span>{{ t('Criar regra automática:') }}</span>
      <input
        v-model="editableKeyword"
        type="text"
        class="rounded-md border border-positive-line bg-surface px-2 py-1 text-xs font-semibold text-ink w-44 focus:border-primary focus:outline-none"
      />
      <span>→ <strong>{{ suggestion.categoryName }}</strong></span>
    </div>

    <div class="flex items-center gap-2 shrink-0">
      <button
        type="button"
        :disabled="saving || !editableKeyword.trim()"
        class="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink hover:bg-primary-hover disabled:opacity-50"
        @click="handleSave"
      >
        {{ saving ? 'A aplicar...' : t('Guardar regra e aplicar aos semelhantes') }}
      </button>
      <button :aria-label="t('Dispensar')"
        type="button"
        class="p-1 text-positive hover:text-positive-strong"
        :title="t('Dispensar')"
        @click="emit('dismiss')"
      >
        <X class="w-4 h-4" />
      </button>
    </div>
  </div>
</template>