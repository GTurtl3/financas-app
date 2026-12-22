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
  accounts: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'save']);
const { dialogRef, titleId } = useModalFocus(() => props.open, () => { if (!props.busy) emit('close'); });

// Variables
const errorMessage = ref('');
const form = reactive({
  from_account_id: '',
  to_account_id: '',
  amountEuros: '',
  date: localTodayISO(),
  description: t('Transferência Interna')
});

// Helper Methods
function initForm() {
  errorMessage.value = '';
  form.from_account_id = props.accounts[0]?.id || '';
  form.to_account_id = props.accounts[1]?.id || props.accounts[0]?.id || '';
  form.amountEuros = '';
  form.date = localTodayISO();
  form.description = t('Transferência Interna');
}

// Main Logic
function handleSubmit() {
  if (props.busy) return;
  errorMessage.value = '';
  if (form.from_account_id === form.to_account_id) {
    errorMessage.value = t('Escolhe duas contas diferentes.');
    return;
  }

  const cents = parseEurosToCents(form.amountEuros);
  if (!cents || cents <= 0) {
    errorMessage.value = t('Indica um valor positivo em euros.');
    return;
  }

  emit('save', {
    from_account_id: Number(form.from_account_id),
    to_account_id: Number(form.to_account_id),
    amount: cents,
    date: form.date,
    description: form.description.trim()
  });
}

// Lifecycle
watch(() => props.open, (isOpen) => {
  if (isOpen) initForm();
});
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 p-4" ref="dialogRef" tabindex="-1" role="dialog" aria-modal="true" :aria-busy="busy" :aria-labelledby="titleId">
    <div class="w-full max-w-md rounded-2xl bg-surface p-6 shadow-xl max-h-[90dvh] overflow-y-auto space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="text-lg font-bold text-ink" :id="titleId">{{ t('Nova Transferência Interna') }}</h2>
        <button type="button" class="btn-icon -mr-2 -mt-2 text-lg leading-none" :aria-label="t('Fechar')" :disabled="busy" @click="emit('close')">✕</button>
      </div>

      <div v-if="errorMessage || submitError" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-xs text-negative" role="alert">
        {{ errorMessage || submitError }}
      </div>

      <form @submit.prevent="handleSubmit">
        <fieldset :disabled="busy" class="min-w-0 space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="internaltransfermodal-field-1" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Conta Origem (-)') }}</label>
            <select id="internaltransfermodal-field-1" v-model="form.from_account_id" required class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm bg-surface">
              <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
            </select>
          </div>
          <div>
            <label for="internaltransfermodal-field-2" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Conta Destino (+)') }}</label>
            <select id="internaltransfermodal-field-2" v-model="form.to_account_id" required class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm bg-surface">
              <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
            </select>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="internaltransfermodal-field-3" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Valor (€)') }}</label>
            <input id="internaltransfermodal-field-3" v-model="form.amountEuros" type="text" required :placeholder="centsToEuroInput(0)" class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm" />
          </div>
          <div>
            <label for="internaltransfermodal-field-4" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Data') }}</label>
            <input id="internaltransfermodal-field-4" v-model="form.date" type="date" required class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm" />
          </div>
        </div>

        <div>
          <label for="internaltransfermodal-field-5" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Descrição') }}</label>
          <input id="internaltransfermodal-field-5" v-model="form.description" type="text" required class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm" />
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="rounded-lg border border-line-strong px-4 py-2 text-sm text-ink-2" :disabled="busy" @click="emit('close')">
{{ t('Cancelar') }} </button>
          <button type="submit" class="rounded-lg bg-inkbtn px-4 py-2 text-sm font-medium text-inkbtn-ink hover:bg-inkbtn-hover" :disabled="busy">
{{ busy ? t('A guardar...') : t('Criar Transferência') }} </button>
        </div>
        </fieldset>
      </form>
    </div>
  </div>
</template>