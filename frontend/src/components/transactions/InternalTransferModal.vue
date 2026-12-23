<script setup>
// Nova transferência interna em UiModal (Ui* do design system).
import { reactive, ref, watch } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { localTodayISO } from '../../utils/localDate.js';
import { centsToEuroInput, parseEurosToCents } from '../../utils/formatters.js';
import UiAlert from '../ui/UiAlert.vue';
import UiButton from '../ui/UiButton.vue';
import UiInput from '../ui/UiInput.vue';
import UiModal from '../ui/UiModal.vue';
import UiSelect from '../ui/UiSelect.vue';
const { t } = useI18n();

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  submitError: { type: String, default: '' },
  accounts: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'save']);
function requestClose() {
  if (!props.busy) emit('close');
}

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
  <UiModal :open="open" size="sm" :busy="busy" :title="t('Nova Transferência Interna')" @close="requestClose">
    <UiAlert v-if="errorMessage || submitError" variant="error" class="mb-4 rounded-lg p-3 text-xs">
      {{ errorMessage || submitError }}
    </UiAlert>

    <form @submit.prevent="handleSubmit">
      <fieldset :disabled="busy" class="min-w-0 space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <UiSelect v-model="form.from_account_id" required :label="t('Conta Origem (-)')" label-class="text-xs">
            <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
          </UiSelect>
          <UiSelect v-model="form.to_account_id" required :label="t('Conta Destino (+)')" label-class="text-xs">
            <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
          </UiSelect>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <UiInput v-model="form.amountEuros" required inputmode="decimal"
            :label="t('Valor (€)')" label-class="text-xs" :placeholder="centsToEuroInput(0)" />
          <UiInput v-model="form.date" type="date" required :label="t('Data')" label-class="text-xs" />
        </div>

        <UiInput v-model="form.description" required :label="t('Descrição')" label-class="text-xs" />

        <div class="flex justify-end gap-2 pt-2">
          <UiButton :disabled="busy" @click="requestClose">{{ t('Cancelar') }}</UiButton>
          <UiButton type="submit" variant="dark" class="font-medium" :disabled="busy" :loading="busy">
            {{ busy ? t('A guardar...') : t('Criar Transferência') }}
          </UiButton>
        </div>
      </fieldset>
    </form>
  </UiModal>
</template>
