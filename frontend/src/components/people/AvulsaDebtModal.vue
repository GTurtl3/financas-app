<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
import { localTodayISO } from '../../utils/localDate.js';
const { t } = useI18n();
import { useModalFocus } from '../../composables/useModalFocus.js';
import { reactive, ref, watch } from 'vue';
import { centsToEuroInput, parseEurosToCents } from '../../utils/formatters.js';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  submitError: { type: String, default: '' },
  person: { type: Object, default: null }
});
const emit = defineEmits(['close', 'save']);
const { dialogRef, titleId } = useModalFocus(() => props.open && Boolean(props.person), () => { if (!props.busy) emit('close'); });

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
  <div v-if="open && person" class="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 p-4" ref="dialogRef" tabindex="-1" role="dialog" aria-modal="true" :aria-busy="busy" :aria-labelledby="titleId">
    <div class="w-full max-w-md rounded-2xl bg-surface p-6 shadow-xl max-h-[90dvh] overflow-y-auto space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="text-lg font-bold text-ink" :id="titleId">{{ t('Nova Dívida Avulsa (') }}{{ person.name }})</h2>
        <button type="button" class="btn-icon -mr-2 -mt-2 text-lg leading-none" :aria-label="t('Fechar')" :disabled="busy" @click="emit('close')">✕</button>
      </div>

      <div v-if="errorMessage || submitError" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-xs text-negative" role="alert">
        {{ errorMessage || submitError }}
      </div>

      <form @submit.prevent="handleSubmit">
        <fieldset :disabled="busy" class="min-w-0 space-y-3">
        <div>
          <label for="avulsadebtmodal-field-1" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Sentido') }}</label>
          <select id="avulsadebtmodal-field-1" v-model="form.direction" class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm bg-surface">
            <option value="OWED_TO_ME">{{ t('Devem-me (Emprestei / Paguei por ele)') }}</option>
            <option value="I_OWE">{{ t('Eu devo (Emprestaram-me / Pagaram por mim)') }}</option>
          </select>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="avulsadebtmodal-field-2" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Valor (€)') }}</label>
            <input id="avulsadebtmodal-field-2" v-model="form.amountEuros" type="text" required :placeholder="centsToEuroInput(0)" class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm" />
          </div>
          <div>
            <label for="avulsadebtmodal-field-3" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Data') }}</label>
            <input id="avulsadebtmodal-field-3" v-model="form.date" type="date" required class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm" />
          </div>
        </div>

        <div>
          <label for="avulsadebtmodal-field-4" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Descrição') }}</label>
          <input id="avulsadebtmodal-field-4" v-model="form.description" type="text" required :placeholder="t('Ex.: Bilhete de cinema em dinheiro')" class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm" />
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="rounded-lg border border-line-strong px-4 py-2 text-sm text-ink-2" :disabled="busy" @click="emit('close')">
{{ t('Cancelar') }} </button>
          <button type="submit" class="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-ink hover:bg-accent-hover" :disabled="busy">
{{ busy ? t('A guardar...') : t('Registar Dívida') }} </button>
        </div>
        </fieldset>
      </form>
    </div>
  </div>
</template>