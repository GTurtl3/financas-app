<script setup>
// Imports
import { reactive, ref, watch } from 'vue';
import { parseEurosToCents } from '../../utils/formatters.js';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  person: { type: Object, default: null }
});
const emit = defineEmits(['close', 'save']);

// Variables
const errorMessage = ref('');
const form = reactive({
  direction: 'OWED_TO_ME',
  amountEuros: '',
  description: '',
  date: new Date().toISOString().slice(0, 10)
});

// Helper Methods
function resetForm() {
  errorMessage.value = '';
  form.direction = 'OWED_TO_ME';
  form.amountEuros = '';
  form.description = '';
  form.date = new Date().toISOString().slice(0, 10);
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
  <div v-if="open && person" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
    <div class="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="text-lg font-bold text-slate-900">Nova Dívida Avulsa ({{ person.name }})</h2>
        <button type="button" class="text-slate-400 hover:text-slate-600" @click="emit('close')">✕</button>
      </div>

      <div v-if="errorMessage" class="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700">
        {{ errorMessage }}
      </div>

      <form class="space-y-3" @submit.prevent="handleSubmit">
        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">Sentido</label>
          <select v-model="form.direction" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
            <option value="OWED_TO_ME">Devem-me (Emprestei / Paguei por ele)</option>
            <option value="I_OWE">Eu devo (Emprestaram-me / Pagaram por mim)</option>
          </select>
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
          <input v-model="form.description" type="text" required placeholder="Ex.: Bilhete de cinema em dinheiro" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700" @click="emit('close')">
            Cancelar
          </button>
          <button type="submit" class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
            Registar Dívida
          </button>
        </div>
      </form>
    </div>
  </div>
</template>