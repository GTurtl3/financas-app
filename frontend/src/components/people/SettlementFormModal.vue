<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
import { localTodayISO } from '../../utils/localDate.js';
const { t } = useI18n();
import { computed, reactive, ref, watch } from 'vue';
import { transactionService } from '../../services/transactionService.js';
import { centsToEuroInput, formatCents, formatDatePt, parseEurosToCents, maskSensitiveText } from '../../utils/formatters.js';
import UiButton from '../ui/UiButton.vue';
import UiModal from '../ui/UiModal.vue';
import UiInput from '../ui/UiInput.vue';
import UiSelect from '../ui/UiSelect.vue';
import UiCheckbox from '../ui/UiCheckbox.vue';
import UiAlert from '../ui/UiAlert.vue';
import UiCard from '../ui/UiCard.vue';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  submitError: { type: String, default: '' },
  person: { type: Object, default: null },
  openDebts: { type: Array, default: () => [] },
  preselectedTransaction: { type: Object, default: null },
  preselectedDebtId: { type: Number, default: null }
});
const emit = defineEmits(['close', 'save']);

// Variables
const errorMessage = ref('');
const searchTerm = ref('');
const searchedTransactions = ref([]);
const loadingSearch = ref(false);

const form = reactive({
  payment_method: 'CASH',
  direction: 'PAID_ME',
  debt_id: '',
  transaction_id: '',
  amountEuros: '',
  date: localTodayISO(),
  reflect_in_cash_account: true,
  notes: ''
});

const selectedTx = computed(() => {
  if (props.preselectedTransaction && props.preselectedTransaction.id === Number(form.transaction_id)) {
    return props.preselectedTransaction;
  }
  return searchedTransactions.value.find((t) => t.id === Number(form.transaction_id)) || null;
});

// Helper Methods
function initForm() {
  errorMessage.value = '';
  searchedTransactions.value = [];
  searchTerm.value = '';

  form.debt_id = props.preselectedDebtId ? String(props.preselectedDebtId) : '';
  form.notes = '';

  if (props.preselectedTransaction) {
    const tx = props.preselectedTransaction;
    form.payment_method = 'BANK_TRANSFER';
    form.transaction_id = String(tx.id);
    form.direction = tx.amount > 0 ? 'PAID_ME' : 'I_PAID';
    form.amountEuros = centsToEuroInput(Math.abs(tx.amount));
    form.date = tx.date;
    searchedTransactions.value = [tx];
  } else {
    form.payment_method = 'CASH';
    form.transaction_id = '';
    form.direction = (props.person?.net_balance ?? 0) >= 0 ? 'PAID_ME' : 'I_PAID';
    form.date = localTodayISO();
    form.reflect_in_cash_account = true;

    const targetDebt = props.openDebts.find((d) => d.id === props.preselectedDebtId);
    if (targetDebt) {
      form.amountEuros = centsToEuroInput(targetDebt.amount - targetDebt.settled_amount);
      form.direction = targetDebt.direction === 'OWED_TO_ME' ? 'PAID_ME' : 'I_PAID';
    } else if (props.person && props.person.net_balance !== 0) {
      form.amountEuros = centsToEuroInput(Math.abs(props.person.net_balance));
    } else {
      form.amountEuros = '';
    }
  }
}

async function searchBankTransactions() {
  loadingSearch.value = true;
  try {
    const res = await transactionService.getAll({ search: searchTerm.value.trim(), limit: 15 });
    searchedTransactions.value = res.items.filter((t) => t.type !== 'TRANSFER');
  } finally {
    loadingSearch.value = false;
  }
}

function handlePickTransaction(tx) {
  form.transaction_id = String(tx.id);
  form.direction = tx.amount > 0 ? 'PAID_ME' : 'I_PAID';
  form.amountEuros = centsToEuroInput(Math.abs(tx.amount));
  form.date = tx.date;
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

  if (form.payment_method === 'BANK_TRANSFER' && !form.transaction_id) {
    errorMessage.value = t('Seleciona a transação bancária correspondente ao acerto.');
    return;
  }

  const payload = {
    person_id: props.person.id,
    debt_id: form.debt_id ? Number(form.debt_id) : null,
    payment_method: form.payment_method,
    direction: form.direction,
    amount: cents,
    date: form.date,
    notes: form.notes.trim() || null
  };

  if (form.payment_method === 'BANK_TRANSFER') {
    payload.transaction_id = Number(form.transaction_id);
  } else {
    payload.reflect_in_cash_account = form.reflect_in_cash_account;
  }

  emit('save', payload);
}

// Lifecycle
watch(() => props.open, (isOpen) => {
  if (isOpen) initForm();
});
</script>

<template>
  <UiModal :open="open && Boolean(person)" :busy="busy" :title="t('Registar Acerto (') + (person?.name || '') + ')'" @close="emit('close')">
    <div class="space-y-4">

      <UiAlert variant="error" v-if="errorMessage || submitError" class="p-3 text-xs">
        {{ errorMessage || submitError }}
      </UiAlert>

      <form @submit.prevent="handleSubmit">
        <fieldset :disabled="busy" class="min-w-0 space-y-3">
        <div class="grid grid-cols-2 gap-2">
          <UiButton
           
            class="rounded-lg border px-3 py-2 text-xs font-semibold transition-colors"
            :class="form.payment_method === 'CASH'
              ? 'bg-primary text-primary-ink border-primary'
              : 'bg-surface text-ink-2 border-line-strong'"
            @click="form.payment_method = 'CASH'"
          >
{{ t('Em Dinheiro') }} </UiButton>
          <UiButton
           
            class="rounded-lg border px-3 py-2 text-xs font-semibold transition-colors"
            :class="form.payment_method === 'BANK_TRANSFER'
              ? 'bg-primary text-primary-ink border-primary'
              : 'bg-surface text-ink-2 border-line-strong'"
            @click="form.payment_method = 'BANK_TRANSFER'"
          >
{{ t('Ligado a Transação Bancária') }} </UiButton>
        </div>

        <!-- Seleção de transação bancária -->
        <UiCard as="div" :padded="false" v-if="form.payment_method === 'BANK_TRANSFER'" class="bg-surface-2 p-3 space-y-2">
          <div class="flex gap-2">
            <UiInput :aria-label="t('Pesquisar transferência / MB WAY')"
              v-model="searchTerm"
              type="text"
              :placeholder="t('Pesquisar transferência / MB WAY...')"
             
              @keyup.enter="searchBankTransactions" class="flex-1" input-class="text-xs" />
            <UiButton variant="dark"
             
              class="rounded-md bg-inkbtn px-3 py-1.5 text-xs font-medium text-inkbtn-ink"
              @click="searchBankTransactions"
            >
              {{ loadingSearch ? '...' : t('Procurar') }}
            </UiButton>
          </div>

          <UiAlert variant="success" v-if="selectedTx" class="p-2 text-xs">
            <strong>{{ t('Selecionada:') }}</strong> {{ formatDatePt(selectedTx.date) }} · {{ maskSensitiveText(selectedTx.description) }} ({{ formatCents(selectedTx.amount) }})
          </UiAlert>

          <UiCard as="div" :padded="false" v-if="searchedTransactions.length > 0" class="max-h-36 overflow-y-auto divide-y divide-line">
            <UiButton variant="ghost"
              v-for="tx in searchedTransactions"
              :key="tx.id"
             
              class="w-full px-2.5 py-1.5 text-left text-xs hover:bg-surface-2 flex items-center justify-between gap-2"
              @click="handlePickTransaction(tx)"
            >
              <span class="truncate">{{ formatDatePt(tx.date) }} · {{ maskSensitiveText(tx.description) }}</span>
              <span class="font-semibold whitespace-nowrap">{{ formatCents(tx.amount) }}</span>
            </UiButton>
          </UiCard>
        </UiCard>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <UiSelect id="settlementformmodal-field-1"
              v-model="form.direction"
              :disabled="form.payment_method === 'BANK_TRANSFER' && Boolean(selectedTx)" :label="t('Sentido')" label-class="text-xs" class="w-full">
              <option value="PAID_ME">{{ t('Pagou-me (Recebi)') }}</option>
              <option value="I_PAID">{{ t('Eu paguei (Enviei)') }}</option>
            </UiSelect>
          </div>

          <div>
            <UiSelect id="settlementformmodal-field-2" v-model="form.debt_id" :label="t('Dívida a Abater')" label-class="text-xs" class="w-full">
              <option value="">{{ t('Saldo global da pessoa') }}</option>
              <option v-for="d in openDebts" :key="d.id" :value="d.id">
                {{ maskSensitiveText(d.description) }} ({{ formatCents(d.amount - d.settled_amount) }} {{ t('em falta)') }} </option>
            </UiSelect>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <UiInput id="settlementformmodal-field-3" v-model="form.amountEuros" type="text" required :placeholder="centsToEuroInput(0)" :label="t('Valor (€)')" label-class="text-xs" class="w-full" />
          </div>
          <div>
            <UiInput id="settlementformmodal-field-4" v-model="form.date" type="date" required :label="t('Data')" label-class="text-xs" class="w-full" />
          </div>
        </div>

        <UiCheckbox v-if="form.payment_method === 'CASH'" v-model="form.reflect_in_cash_account" class="inline-flex items-center gap-2 text-xs font-medium text-ink-2">
{{ t('Refletir este movimento na conta "Dinheiro"') }} </UiCheckbox>

        <div>
          <UiInput id="settlementformmodal-field-5" v-model="form.notes" type="text" :label="t('Notas (opcional)')" label-class="text-xs" class="w-full" />
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <UiButton class="rounded-lg border border-line-strong px-4 py-2 text-sm text-ink-2" :disabled="busy" @click="emit('close')">
{{ t('Cancelar') }} </UiButton>
          <UiButton variant="primary" type="submit" :loading="busy" class="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover" :disabled="busy">
{{ busy ? t('A guardar...') : t('Confirmar Acerto') }} </UiButton>
        </div>
        </fieldset>
      </form>
    </div>
  </UiModal>
</template>
