<script setup>
// Imports
import { ref, watch } from 'vue';
import { centsToEuroInput, formatCents, parseEurosToCents } from '../../utils/formatters.js';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  transaction: { type: Object, default: null },
  people: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'save']);

// Variables
const errorMessage = ref('');
const splits = ref([]);

// Helper Methods
function resetSplits() {
  errorMessage.value = '';
  splits.value = [
    {
      person_id: props.people[0]?.id || '',
      amountEuros: props.transaction ? centsToEuroInput(Math.round(Math.abs(props.transaction.amount) / 2)) : '',
      description: ''
    }
  ];
}

function addSplitRow() {
  splits.value.push({ person_id: props.people[0]?.id || '', amountEuros: '', description: '' });
}

function removeSplitRow(index) {
  splits.value.splice(index, 1);
}

function divideEquallyIncludingMe() {
  if (!props.transaction || splits.value.length === 0) return;
  const totalAbs = Math.abs(props.transaction.amount);
  const shareCents = Math.round(totalAbs / (splits.value.length + 1));
  splits.value.forEach((row) => {
    row.amountEuros = centsToEuroInput(shareCents);
  });
}

// Main Logic
function handleSubmit() {
  errorMessage.value = '';
  if (!props.transaction) return;

  const parsedSplits = [];
  let sumCents = 0;

  for (const row of splits.value) {
    const cents = parseEurosToCents(row.amountEuros);
    if (!row.person_id || !cents || cents <= 0) {
      errorMessage.value = 'Seleciona a pessoa e indica um valor positivo em cada linha.';
      return;
    }
    sumCents += cents;
    parsedSplits.push({
      person_id: Number(row.person_id),
      amount: cents,
      description: row.description.trim() || undefined
    });
  }

  if (sumCents > Math.abs(props.transaction.amount)) {
    errorMessage.value = 'A soma das divisões não pode ultrapassar o valor da transação.';
    return;
  }

  emit('save', {
    transaction_id: props.transaction.id,
    splits: parsedSplits
  });
}

// Lifecycle
watch(() => props.open, (isOpen) => {
  if (isOpen) resetSplits();
});
</script>

<template>
  <div v-if="open && transaction" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
    <div class="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4">
      <div class="flex items-center justify-between">
        <div>
          <h2 class="text-lg font-bold text-slate-900">Dividir Movimento com Pessoas</h2>
          <p class="text-xs text-slate-500 mt-0.5">
            {{ transaction.description }} · Total: <strong>{{ formatCents(Math.abs(transaction.amount)) }}</strong>
          </p>
        </div>
        <button type="button" class="text-slate-400 hover:text-slate-600" @click="emit('close')">✕</button>
      </div>

      <div v-if="people.length === 0" class="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800">
        Ainda não tens pessoas registadas. Cria primeiro uma pessoa na página "Pessoas & Dívidas".
      </div>

      <div v-if="errorMessage" class="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700">
        {{ errorMessage }}
      </div>

      <form v-if="people.length > 0" class="space-y-3" @submit.prevent="handleSubmit">
        <div class="flex items-center justify-between">
          <button
            type="button"
            class="text-xs font-medium text-indigo-600 hover:underline"
            @click="divideEquallyIncludingMe"
          >
            Dividir em partes iguais (incluindo a minha parte)
          </button>
          <button type="button" class="text-xs font-medium text-emerald-600 hover:underline" @click="addSplitRow">
            + Adicionar pessoa
          </button>
        </div>

        <div v-for="(row, idx) in splits" :key="idx" class="grid grid-cols-12 gap-2 items-center">
          <select v-model="row.person_id" required class="col-span-5 rounded-lg border border-slate-300 px-2.5 py-2 text-sm bg-white">
            <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>

          <input
            v-model="row.amountEuros"
            type="text"
            required
            placeholder="Valor (€)"
            class="col-span-3 rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />

          <input
            v-model="row.description"
            type="text"
            placeholder="Nota (opcional)"
            class="col-span-3 rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />

          <button
            v-if="splits.length > 1"
            type="button"
            class="col-span-1 text-rose-500 hover:text-rose-700 text-sm"
            @click="removeSplitRow(idx)"
          >
            ✕
          </button>
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700" @click="emit('close')">
            Cancelar
          </button>
          <button type="submit" class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
            Guardar Divisão
          </button>
        </div>
      </form>
    </div>
  </div>
</template>