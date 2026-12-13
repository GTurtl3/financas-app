<script setup>
// Imports
import { computed, reactive, ref, watch } from 'vue';
import { transactionService } from '../../services/transactionService.js';
import { centsToEuroInput, formatCents, formatDatePt, parseEurosToCents } from '../../utils/formatters.js';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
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
  date: new Date().toISOString().slice(0, 10),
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
    form.date = new Date().toISOString().slice(0, 10);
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
  errorMessage.value = '';
  if (!props.person) return;

  const cents = parseEurosToCents(form.amountEuros);
  if (!cents || cents <= 0) {
    errorMessage.value = 'Indica um valor positivo em euros.';
    return;
  }

  if (form.payment_method === 'BANK_TRANSFER' && !form.transaction_id) {
    errorMessage.value = 'Seleciona a transação bancária correspondente ao acerto.';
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
  <div v-if="open && person" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
    <div class="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
      <div class="flex items-center justify-between">
        <h2 class="text-lg font-bold text-slate-900">Registar Acerto ({{ person.name }})</h2>
        <button type="button" class="text-slate-400 hover:text-slate-600" @click="emit('close')">✕</button>
      </div>

      <div v-if="errorMessage" class="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700">
        {{ errorMessage }}
      </div>

      <form class="space-y-3" @submit.prevent="handleSubmit">
        <div class="grid grid-cols-2 gap-2">
          <button
            type="button"
            class="rounded-lg border px-3 py-2 text-xs font-semibold transition-colors"
            :class="form.payment_method === 'CASH'
              ? 'bg-emerald-600 text-white border-emerald-600'
              : 'bg-white text-slate-700 border-slate-300'"
            @click="form.payment_method = 'CASH'"
          >
            Em Dinheiro
          </button>
          <button
            type="button"
            class="rounded-lg border px-3 py-2 text-xs font-semibold transition-colors"
            :class="form.payment_method === 'BANK_TRANSFER'
              ? 'bg-emerald-600 text-white border-emerald-600'
              : 'bg-white text-slate-700 border-slate-300'"
            @click="form.payment_method = 'BANK_TRANSFER'"
          >
            Ligado a Transação Bancária
          </button>
        </div>

        <!-- Seleção de transação bancária -->
        <div v-if="form.payment_method === 'BANK_TRANSFER'" class="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-2">
          <div class="flex gap-2">
            <input
              v-model="searchTerm"
              type="text"
              placeholder="Pesquisar transferência / MB WAY..."
              class="flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              @keyup.enter="searchBankTransactions"
            />
            <button
              type="button"
              class="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
              @click="searchBankTransactions"
            >
              {{ loadingSearch ? '...' : 'Procurar' }}
            </button>
          </div>

          <div v-if="selectedTx" class="rounded-md bg-emerald-50 border border-emerald-200 p-2 text-xs text-emerald-900">
            <strong>Selecionada:</strong> {{ formatDatePt(selectedTx.date) }} · {{ selectedTx.description }} ({{ formatCents(selectedTx.amount) }})
          </div>

          <div v-if="searchedTransactions.length > 0" class="max-h-36 overflow-y-auto divide-y divide-slate-200 bg-white rounded-md border border-slate-200">
            <button
              v-for="tx in searchedTransactions"
              :key="tx.id"
              type="button"
              class="w-full px-2.5 py-1.5 text-left text-xs hover:bg-slate-100 flex items-center justify-between gap-2"
              @click="handlePickTransaction(tx)"
            >
              <span class="truncate">{{ formatDatePt(tx.date) }} · {{ tx.description }}</span>
              <span class="font-semibold whitespace-nowrap">{{ formatCents(tx.amount) }}</span>
            </button>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1">Sentido</label>
            <select
              v-model="form.direction"
              :disabled="form.payment_method === 'BANK_TRANSFER' && Boolean(selectedTx)"
              class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white disabled:bg-slate-100"
            >
              <option value="PAID_ME">Pagou-me (Recebi)</option>
              <option value="I_PAID">Eu paguei (Enviei)</option>
            </select>
          </div>

          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1">Dívida a Abater</label>
            <select v-model="form.debt_id" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
              <option value="">Saldo global da pessoa</option>
              <option v-for="d in openDebts" :key="d.id" :value="d.id">
                {{ d.description }} ({{ formatCents(d.amount - d.settled_amount) }} em falta)
              </option>
            </select>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1">Valor (€)</label>
            <input v-model="form.amountEuros" type="text" required placeholder="0.00" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1">Data</label>
            <input v-model="form.date" type="date" required class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        </div>

        <label v-if="form.payment_method === 'CASH'" class="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
          <input v-model="form.reflect_in_cash_account" type="checkbox" class="rounded border-slate-300 text-emerald-600" />
          Refletir este movimento na conta "Dinheiro"
        </label>

        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">Notas (opcional)</label>
          <input v-model="form.notes" type="text" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700" @click="emit('close')">
            Cancelar
          </button>
          <button type="submit" class="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700">
            Confirmar Acerto
          </button>
        </div>
      </form>
    </div>
  </div>
</template>