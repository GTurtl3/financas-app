<script setup>
// Imports
import { reactive, ref } from 'vue';
import { Pencil, Trash2 } from 'lucide-vue-next';
import { accountService } from '../../services/accountService.js';
import { centsToEuroInput, formatCents, parseEurosToCents } from '../../utils/formatters.js';

// Props & Emits
const props = defineProps({
  accounts: { type: Array, default: () => [] }
});
const emit = defineEmits(['refresh', 'error']);

// Variables
const editingId = ref(null);
const form = reactive({
  name: '',
  type: 'BANK',
  parser_type: 'MANUAL',
  initialBalanceEuros: '0.00',
  is_active: true
});

// Helper Methods
function resetForm() {
  editingId.value = null;
  form.name = '';
  form.type = 'BANK';
  form.parser_type = 'MANUAL';
  form.initialBalanceEuros = '0.00';
  form.is_active = true;
}

function startEdit(account) {
  editingId.value = account.id;
  form.name = account.name;
  form.type = account.type;
  form.parser_type = account.parser_type;
  form.initialBalanceEuros = centsToEuroInput(account.initial_balance);
  form.is_active = account.is_active === 1;
}

// Main Logic
async function handleSubmit() {
  const initialCents = parseEurosToCents(form.initialBalanceEuros);
  if (initialCents === null) {
    emit('error', 'Saldo inicial inválido.');
    return;
  }

  try {
    const payload = {
      name: form.name.trim(),
      type: form.type,
      parser_type: form.parser_type,
      initial_balance: initialCents,
      is_active: form.is_active
    };

    if (editingId.value) {
      await accountService.update(editingId.value, payload);
    } else {
      await accountService.create(payload);
    }
    resetForm();
    emit('refresh');
  } catch (error) {
    emit('error', error.message);
  }
}

async function handleDelete(account) {
  if (!window.confirm(`Eliminar a conta "${account.name}"?`)) return;
  try {
    await accountService.remove(account.id);
    emit('refresh');
  } catch (error) {
    emit('error', error.message);
  }
}
</script>

<template>
  <div class="space-y-5">
    <form class="bg-slate-50 rounded-xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end" @submit.prevent="handleSubmit">
      <div class="sm:col-span-2">
        <label class="block text-xs font-medium text-slate-600 mb-1">Nome da Conta</label>
        <input v-model="form.name" type="text" required placeholder="Ex.: Santander" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
      </div>
      <div>
        <label class="block text-xs font-medium text-slate-600 mb-1">Tipo</label>
        <select v-model="form.type" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
          <option value="BANK">BANK</option>
          <option value="REVOLUT">REVOLUT</option>
          <option value="CASH">CASH</option>
        </select>
      </div>
      <div>
        <label class="block text-xs font-medium text-slate-600 mb-1">Parser</label>
        <select v-model="form.parser_type" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
          <option value="SANTANDER">SANTANDER</option>
          <option value="REVOLUT">REVOLUT</option>
          <option value="MANUAL">MANUAL</option>
        </select>
      </div>
      <div>
        <label class="block text-xs font-medium text-slate-600 mb-1">Saldo Inicial (€)</label>
        <input v-model="form.initialBalanceEuros" type="text" required class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
      </div>
      <div class="flex gap-2">
        <button type="submit" class="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700">
          {{ editingId ? 'Atualizar' : 'Adicionar' }}
        </button>
        <button v-if="editingId" type="button" class="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-600" @click="resetForm">
          Cancelar
        </button>
      </div>
    </form>

    <div class="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
      <div v-for="acc in accounts" :key="acc.id" class="px-4 py-3 bg-white flex items-center justify-between gap-4 text-sm">
        <div>
          <p class="font-semibold text-slate-900">
            {{ acc.name }}
            <span v-if="!acc.is_active" class="ml-2 text-xs text-slate-400">(Inativa)</span>
          </p>
          <p class="text-xs text-slate-500">
            Tipo: {{ acc.type }} · Parser: {{ acc.parser_type }} · Saldo inicial: {{ formatCents(acc.initial_balance) }}
          </p>
        </div>

        <div class="flex items-center gap-3">
          <span class="font-bold text-slate-900">{{ formatCents(acc.current_balance) }}</span>
          <button type="button" class="p-1 text-slate-400 hover:text-slate-700" @click="startEdit(acc)">
            <Pencil class="w-4 h-4" />
          </button>
          <button type="button" class="p-1 text-slate-400 hover:text-rose-600" @click="handleDelete(acc)">
            <Trash2 class="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>