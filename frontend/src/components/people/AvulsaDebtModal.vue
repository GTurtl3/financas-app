<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
import { localTodayISO } from '../../utils/localDate.js';
const { t } = useI18n();
import { reactive, ref, watch } from 'vue';
import { centsToEuroInput, parseEurosToCents } from '../../utils/formatters.js';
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
  direction: 'OWED_TO_ME',
  amountEuros: '',
  description: '',
  date: localTodayISO()
});

// Helper Methods
function resetForm() {
  errorMessage.value = '';
  form.direction = 'OWED_TO_ME';
  form.amountEuros = '';
  form.description = '';
  form.date = localTodayISO();
}

// Main Logic
function handleSubmit() {
  if (props.busy) return;
  errorMessage.value = '';
  if (!props.person) return;

  const cents = parseEurosToCents(form.amountEuros);
  if (!cents || cents <= 0) {
    errorMessage.value = t('Indica um valor positivo em euros.');
    return;
  }

  emit('save', {
    person_id: props.person.id,
    direction: form.direction,
    amount: cents,
    description: form.description.trim(),
    date: form.date
  });
}

// Lifecycle
watch(() => props.open, (isOpen) => {
  if (isOpen) resetForm();
});
</script>

<template>
  <UiModal :open="open && Boolean(person)" :busy="busy" size="sm" :title="t('Nova Dívida Avulsa (') + (person?.name || '') + ')'" @close="emit('close')">
    <div class="space-y-4">

      <UiAlert variant="error" v-if="errorMessage || submitError" class="p-3 text-xs">
        {{ errorMessage || submitError }}
      </UiAlert>

      <form @submit.prevent="handleSubmit">
        <fieldset :disabled="busy" class="min-w-0 space-y-3">
        <div>
          <UiSelect id="avulsadebtmodal-field-1" v-model="form.direction" :label="t('Sentido')" label-class="text-xs" class="w-full">
            <option value="OWED_TO_ME">{{ t('Devem-me (Emprestei / Paguei por ele)') }}</option>
            <option value="I_OWE">{{ t('Eu devo (Emprestaram-me / Pagaram por mim)') }}</option>
          </UiSelect>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <UiInput id="avulsadebtmodal-field-2" v-model="form.amountEuros" type="text" required :placeholder="centsToEuroInput(0)" :label="t('Valor (€)')" label-class="text-xs" class="w-full" />
          </div>
          <div>
            <UiInput id="avulsadebtmodal-field-3" v-model="form.date" type="date" required :label="t('Data')" label-class="text-xs" class="w-full" />
          </div>
        </div>

        <div>
          <UiInput id="avulsadebtmodal-field-4" v-model="form.description" type="text" required :placeholder="t('Ex.: Bilhete de cinema em dinheiro')" :label="t('Descrição')" label-class="text-xs" class="w-full" />
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <UiButton class="rounded-lg border border-line-strong px-4 py-2 text-sm text-ink-2" :disabled="busy" @click="emit('close')">
{{ t('Cancelar') }} </UiButton>
          <UiButton variant="primary" type="submit" :loading="busy" class="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-ink hover:bg-accent-hover" :disabled="busy">
{{ busy ? t('A guardar...') : t('Registar Dívida') }} </UiButton>
        </div>
        </fieldset>
      </form>
    </div>
  </UiModal>
</template>
