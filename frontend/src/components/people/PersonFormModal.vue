<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { useModalFocus } from '../../composables/useModalFocus.js';
import { reactive, ref, watch } from 'vue';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  submitError: { type: String, default: '' },
  person: { type: Object, default: null }
});
const emit = defineEmits(['close', 'save']);
const { dialogRef, titleId } = useModalFocus(() => props.open, () => { if (!props.busy) emit('close'); });

// Variables
const errorMessage = ref('');
const form = reactive({
  name: '',
  type: 'PERSON',
  match_keywords: '',
  notes: ''
});

// Helper Methods
function resetForm() {
  errorMessage.value = '';
  if (props.person) {
    form.name = props.person.name;
    form.type = props.person.type || 'PERSON';
    form.match_keywords = props.person.match_keywords || '';
    form.notes = props.person.notes || '';
  } else {
    form.name = '';
    form.type = 'PERSON';
    form.match_keywords = '';
    form.notes = '';
  }
}

// Main Logic
function handleSubmit() {
  if (props.busy) return;
  errorMessage.value = '';
  if (!form.name.trim()) {
    errorMessage.value = t('O nome é obrigatório.');
    return;
  }

  emit('save', {
    id: props.person?.id || null,
    payload: {
      name: form.name.trim(),
      type: form.type,
      match_keywords: form.match_keywords.trim() || null,
      notes: form.notes.trim() || null
    }
  });
}

// Lifecycle
watch(() => props.open, (isOpen) => {
  if (isOpen) resetForm();
});
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 p-4" ref="dialogRef" tabindex="-1" role="dialog" aria-modal="true" :aria-busy="busy" :aria-labelledby="titleId">
    <div class="w-full max-w-md rounded-2xl bg-surface p-6 shadow-xl max-h-[90dvh] overflow-y-auto space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="text-lg font-bold text-ink" :id="titleId">
          {{ person ? t('Editar Perfil') : t('Novo Perfil') }}
        </h2>
        <button type="button" class="btn-icon -mr-2 -mt-2 text-lg leading-none" :aria-label="t('Fechar')" :disabled="busy" @click="emit('close')">✕</button>
      </div>

      <div v-if="errorMessage || submitError" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-xs text-negative" role="alert">
        {{ errorMessage || submitError }}
      </div>

      <form @submit.prevent="handleSubmit">
        <fieldset :disabled="busy" class="min-w-0 space-y-3">
        <div class="grid grid-cols-3 gap-3">
          <div class="col-span-2">
            <label for="personformmodal-field-1" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Nome') }}</label>
            <input id="personformmodal-field-1"
              v-model="form.name"
              type="text"
              required
              :placeholder="t('Ex.: João Borges')"
              class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label for="personformmodal-field-2" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Tipo') }}</label>
            <select id="personformmodal-field-2" v-model="form.type" class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm bg-surface">
              <option value="PERSON">{{ t('Pessoa') }}</option>
              <option value="ENTITY">{{ t('Entidade') }}</option>
            </select>
          </div>
        </div>

        <div>
          <label for="personformmodal-field-3" class="block text-xs font-medium text-ink-2 mb-1">
{{ t('Palavras-chave nos extratos (separadas por vírgula)') }} </label>
          <input id="personformmodal-field-3"
            v-model="form.match_keywords"
            type="text"
            :placeholder="t('Ex.: Joao Borges,MB WAY Joao')"
            class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm"
          />
          <p class="text-xs text-muted mt-1">
{{ t('Usadas para detetar automaticamente transferências/MB WAY nos extratos.') }} </p>
        </div>

        <div>
          <label for="personformmodal-field-4" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Notas (opcional)') }}</label>
          <input id="personformmodal-field-4" v-model="form.notes" type="text" class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm" />
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="rounded-lg border border-line-strong px-4 py-2 text-sm text-ink-2" :disabled="busy" @click="emit('close')">
{{ t('Cancelar') }} </button>
          <button type="submit" class="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover" :disabled="busy">
{{ busy ? t('A guardar...') : t('Guardar') }} </button>
        </div>
        </fieldset>
      </form>
    </div>
  </div>
</template>