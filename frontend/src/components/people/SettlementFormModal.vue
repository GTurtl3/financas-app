<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
import { localTodayISO } from '../../utils/localDate.js';
const { t } = useI18n();
import { useModalFocus } from '../../composables/useModalFocus.js';
import { computed, reactive, ref, watch } from 'vue';
import { transactionService } from '../../services/transactionService.js';
import { centsToEuroInput, formatCents, formatDatePt, parseEurosToCents } from '../../utils/formatters.js';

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
const { dialogRef, titleId } = useModalFocus(() => props.open && Boolean(props.person), () => { if (!props.busy) emit('close'); });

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
  <div v-if="open && person" class="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 p-4" ref="dialogRef" tabindex="-1" role="dialog" aria-modal="true" :aria-busy="busy" :aria-labelledby="titleId">
    <div class="w-full max-w-lg rounded-2xl bg-surface p-6 shadow-xl space-y-4 max-h-[90dvh] overflow-y-auto">
      <div class="flex items-center justify-between">
        <h2 class="text-lg font-bold text-ink" :id="titleId">{{ t('Registar Acerto (') }}{{ person.name }})</h2>
        <button type="button" class="btn-icon -mr-2 -mt-2 text-lg leading-none" :aria-label="t('Fechar')" :disabled="busy" @click="emit('close')">✕</button>
      </div>

      <div v-if="errorMessage || submitError" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-xs text-negative" role="alert">
        {{ errorMessage || submitError }}
      </div>

      <form @submit.prevent="handleSubmit">
        <fieldset :disabled="busy" class="min-w-0 space-y-3">
        <div class="grid grid-cols-2 gap-2">
          <button
            type="button"
            class="rounded-lg border px-3 py-2 text-xs font-semibold transition-colors"
            :class="form.payment_method === 'CASH'
              ? 'bg-primary text-primary-ink border-primary'
              : 'bg-surface text-ink-2 border-line-strong'"
            @click="form.payment_method = 'CASH'"
          >
{{ t('Em Dinheiro') }} </button>
          <button
            type="button"
            class="rounded-lg border px-3 py-2 text-xs font-semibold transition-colors"
            :class="form.payment_method === 'BANK_TRANSFER'
              ? 'bg-primary text-primary-ink border-primary'
              : 'bg-surface text-ink-2 border-line-strong'"
            @click="form.payment_method = 'BANK_TRANSFER'"
          >
{{ t('Ligado a Transação Bancária') }} </button>
        </div>

        <!-- Seleção de transação bancária -->
        <div v-if="form.payment_method === 'BANK_TRANSFER'" class="rounded-lg bg-surface-2 border border-line p-3 space-y-2">
          <div class="flex gap-2">
            <input :aria-label="t('Pesquisar transferência / MB WAY')"
              v-model="searchTerm"
              type="text"
              :placeholder="t('Pesquisar transferência / MB WAY...')"
              class="flex-1 rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-xs"
              @keyup.enter="searchBankTransactions"
            />
            <button
              type="button"
              class="rounded-md bg-inkbtn px-3 py-1.5 text-xs font-medium text-inkbtn-ink"
              @click="searchBankTransactions"
            >
              {{ loadingSearch ? '...' : t('Procurar') }}
            </button>
          </div>

          <div v-if="selectedTx" class="rounded-md bg-positive-soft border border-positive-line p-2 text-xs text-positive-strong">
            <strong>{{ t('Selecionada:') }}</strong> {{ formatDatePt(selectedTx.date) }} · {{ selectedTx.description }} ({{ formatCents(selectedTx.amount) }})
          </div>

          <div v-if="searchedTransactions.length > 0" class="max-h-36 overflow-y-auto divide-y divide-line bg-surface rounded-md border border-line">
            <button
              v-for="tx in searchedTransactions"
              :key="tx.id"
              type="button"
              class="w-full px-2.5 py-1.5 text-left text-xs hover:bg-surface-2 flex items-center justify-between gap-2"
              @click="handlePickTransaction(tx)"
            >
              <span class="truncate">{{ formatDatePt(tx.date) }} · {{ tx.description }}</span>
              <span class="font-semibold whitespace-nowrap">{{ formatCents(tx.amount) }}</span>
            </button>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="settlementformmodal-field-1" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Sentido') }}</label>
            <select id="settlementformmodal-field-1"
              v-model="form.direction"
              :disabled="form.payment_method === 'BANK_TRANSFER' && Boolean(selectedTx)"
              class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm bg-surface disabled:bg-surface-2"
            >
              <option value="PAID_ME">{{ t('Pagou-me (Recebi)') }}</option>
              <option value="I_PAID">{{ t('Eu paguei (Enviei)') }}</option>
            </select>
          </div>

          <div>
            <label for="settlementformmodal-field-2" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Dívida a Abater') }}</label>
            <select id="settlementformmodal-field-2" v-model="form.debt_id" class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm bg-surface">
              <option value="">{{ t('Saldo global da pessoa') }}</option>
              <option v-for="d in openDebts" :key="d.id" :value="d.id">
                {{ d.description }} ({{ formatCents(d.amount - d.settled_amount) }} {{ t('em falta)') }} </option>
            </select>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="settlementformmodal-field-3" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Valor (€)') }}</label>
            <input id="settlementformmodal-field-3" v-model="form.amountEuros" type="text" required :placeholder="centsToEuroInput(0)" class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm" />
          </div>
          <div>
            <label for="settlementformmodal-field-4" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Data') }}</label>
            <input id="settlementformmodal-field-4" v-model="form.date" type="date" required class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm" />
          </div>
        </div>

        <label v-if="form.payment_method === 'CASH'" class="inline-flex items-center gap-2 text-xs font-medium text-ink-2 cursor-pointer">
          <input v-model="form.reflect_in_cash_account" type="checkbox" class="rounded border-line-strong text-positive" />
{{ t('Refletir este movimento na conta "Dinheiro"') }} </label>

        <div>
          <label for="settlementformmodal-field-5" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Notas (opcional)') }}</label>
          <input id="settlementformmodal-field-5" v-model="form.notes" type="text" class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm" />
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="rounded-lg border border-line-strong px-4 py-2 text-sm text-ink-2" :disabled="busy" @click="emit('close')">
{{ t('Cancelar') }} </button>
          <button type="submit" class="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover" :disabled="busy">
{{ busy ? t('A guardar...') : t('Confirmar Acerto') }} </button>
        </div>
        </fieldset>
      </form>
    </div>
  </div>
</template>