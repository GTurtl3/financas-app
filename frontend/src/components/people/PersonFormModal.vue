<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { reactive, ref, watch } from 'vue';
import UiButton from '../ui/UiButton.vue';
import UiModal from '../ui/UiModal.vue';
import UiInput from '../ui/UiInput.vue';
import UiSelect from '../ui/UiSelect.vue';
import UiAlert from '../ui/UiAlert.vue';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  submitError: { type: String, default: '' },
  person: { type: Object, default: null }
});
const emit = defineEmits(['close', 'save']);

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
  <UiModal :open="open" :busy="busy" size="sm" :title="person ? t('Editar Perfil') : t('Novo Perfil')" @close="emit('close')">
    <div class="space-y-4">

      <UiAlert variant="error" v-if="errorMessage || submitError" class="p-3 text-xs">
        {{ errorMessage || submitError }}
      </UiAlert>

      <form @submit.prevent="handleSubmit">
        <fieldset :disabled="busy" class="min-w-0 space-y-3">
        <div class="grid grid-cols-3 gap-3">
          <div class="col-span-2">
            <UiInput id="personformmodal-field-1"
              v-model="form.name"
              type="text"
              required
              :placeholder="t('Ex.: João Borges')" :label="t('Nome')" label-class="text-xs" class="w-full" />
          </div>
          <div>
            <UiSelect id="personformmodal-field-2" v-model="form.type" :label="t('Tipo')" label-class="text-xs" class="w-full">
              <option value="PERSON">{{ t('Pessoa') }}</option>
              <option value="ENTITY">{{ t('Entidade') }}</option>
            </UiSelect>
          </div>
        </div>

        <div>
          <UiInput id="personformmodal-field-3"
            v-model="form.match_keywords"
            type="text"
            :placeholder="t('Ex.: Joao Borges,MB WAY Joao')" :label="t('Palavras-chave nos extratos (separadas por vírgula)')" label-class="text-xs" class="w-full" />
          <p class="text-xs text-muted mt-1">
{{ t('Usadas para detetar automaticamente transferências/MB WAY nos extratos.') }} </p>
        </div>

        <div>
          <UiInput id="personformmodal-field-4" v-model="form.notes" type="text" :label="t('Notas (opcional)')" label-class="text-xs" class="w-full" />
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <UiButton class="rounded-lg border border-line-strong px-4 py-2 text-sm text-ink-2" :disabled="busy" @click="emit('close')">
{{ t('Cancelar') }} </UiButton>
          <UiButton variant="primary" type="submit" :loading="busy" class="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover" :disabled="busy">
{{ busy ? t('A guardar...') : t('Guardar') }} </UiButton>
        </div>
        </fieldset>
      </form>
    </div>
  </UiModal>
</template>
