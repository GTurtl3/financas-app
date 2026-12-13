<script setup>
// Imports
import { reactive, ref, watch } from 'vue';
import { parseEurosToCents } from '../../utils/formatters.js';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  accounts: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'save']);

// Variables
const errorMessage = ref('');
const form = reactive({
  from_account_id: '',
  to_account_id: '',
  amountEuros: '',
  date: new Date().toISOString().slice(0, 10),
  description: 'Transferência Interna'
});

// Helper Methods
function initForm() {
  errorMessage.value = '';
  form.from_account_id = props.accounts[0]?.id || '';
  form.to_account_id = props.accounts[1]?.id || props.accounts[0]?.id || '';
  form.amountEuros = '';
  form.date = new Date().toISOString().slice(0, 10);
  form.description = 'Transferência Interna';
}

// Main Logic
function handleSubmit() {
  errorMessage.value = '';
  if (form.from_account_id === form.to_account_id) {
    errorMessage.value = 'Escolhe duas contas diferentes.';
    return;
  }

  const cents = parseEurosToCents(form.amountEuros);
  if (!cents || cents <= 0) {
    errorMessage.value = 'Indica um valor positivo em euros.';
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
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
    <div class="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="text-lg font-bold text-slate-900">Nova Transferência Interna</h2>
        <button type="button" class="text-slate-400 hover:text-slate-600" @click="emit('close')">✕</button>
      </div>

      <div v-if="errorMessage" class="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700">
        {{ errorMessage }}
      </div>

      <form class="space-y-3" @submit.prevent="handleSubmit">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1">Conta Origem (-)</label>
            <select v-model="form.from_account_id" required class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
              <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1">Conta Destino (+)</label>
            <select v-model="form.to_account_id" required class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
              <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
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

        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">Descrição</label>
          <input v-model="form.description" type="text" required class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700" @click="emit('close')">
            Cancelar
          </button>
          <button type="submit" class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800">
            Criar Transferência
          </button>
        </div>
      </form>
    </div>
  </div>
</template>