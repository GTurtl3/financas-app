<script setup>
// Imports
import { reactive, ref, watch } from 'vue';
import { centsToEuroInput, getCurrentYearMonth, parseEurosToCents } from '../../utils/formatters.js';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  transaction: { type: Object, default: null },
  accounts: { type: Array, default: () => [] },
  categories: { type: Array, default: () => [] },
  people: { type: Array, default: () => [] },
  tags: { type: Array, default: () => [] }
});

const emit = defineEmits(['close', 'save']);

// Variables
const errorMessage = ref('');
const form = reactive({
  account_id: '',
  category_id: '',
  person_id: '',
  tag_ids: [],
  date: `${getCurrentYearMonth()}-01`,
  amountEuros: '',
  direction: 'OUT',
  description: '',
  type: 'EXPENSE',
  notes: ''
});

// Helper Methods
function toggleTagId(tagId) {
  if (form.tag_ids.includes(tagId)) {
    form.tag_ids = form.tag_ids.filter((id) => id !== tagId);
  } else {
    form.tag_ids = [...form.tag_ids, tagId];
  }
}

function resetForm() {
  errorMessage.value = '';
  if (props.transaction) {
    form.account_id = props.transaction.account_id;
    form.category_id = props.transaction.category_id ?? '';
    form.person_id = props.transaction.person_id ?? '';
    form.tag_ids = (props.transaction.tags || []).map((t) => t.id);
    form.date = props.transaction.date;
    form.amountEuros = centsToEuroInput(Math.abs(props.transaction.amount));
    form.direction = props.transaction.amount < 0 ? 'OUT' : 'IN';
    form.description = props.transaction.description;
    form.type = props.transaction.type;
    form.notes = props.transaction.notes || '';
  } else {
    form.account_id = props.accounts[0]?.id || '';
    form.category_id = '';
    form.person_id = '';
    form.tag_ids = [];
    form.date = new Date().toISOString().slice(0, 10);
    form.amountEuros = '';
    form.direction = 'OUT';
    form.description = '';
    form.type = 'EXPENSE';
    form.notes = '';
  }
}

function handleTypeChange() {
  if (form.type === 'EXPENSE') form.direction = 'OUT';
  if (form.type === 'INCOME' || form.type === 'REFUND') form.direction = 'IN';
}

// Main Logic
function handleSubmit() {
  errorMessage.value = '';
  const cents = parseEurosToCents(form.amountEuros);
  if (!cents || cents <= 0) {
    errorMessage.value = 'Indica um valor positivo em euros (ex.: 12.50).';
    return;
  }

  const signedAmount = form.direction === 'OUT' ? -Math.abs(cents) : Math.abs(cents);
  const payload = {
    account_id: Number(form.account_id),
    category_id: form.category_id ? Number(form.category_id) : null,
    date: form.date,
    amount: signedAmount,
    description: form.description.trim(),
    type: form.type,
    notes: form.notes.trim() || null
  };

  if (props.people.length > 0) {
    payload.person_id = form.person_id ? Number(form.person_id) : null;
  }
  if (props.tags.length > 0) {
    payload.tag_ids = form.tag_ids;
  }

  emit('save', {
    id: props.transaction?.id || null,
    payload
  });
}

// Lifecycle
watch(() => props.open, (isOpen) => {
  if (isOpen) resetForm();
});
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
    <div class="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="text-lg font-bold text-slate-900">
          {{ transaction ? 'Editar Movimento' : 'Novo Movimento' }}
        </h2>
        <button type="button" class="text-slate-400 hover:text-slate-600" @click="emit('close')">✕</button>
      </div>

      <div v-if="errorMessage" class="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700">
        {{ errorMessage }}
      </div>

      <form class="space-y-3" @submit.prevent="handleSubmit">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1">Conta</label>
            <select v-model="form.account_id" required class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
              <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1">Data</label>
            <input v-model="form.date" type="date" required class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        </div>

        <div class="grid grid-cols-3 gap-3">
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1">Tipo</label>
            <select v-model="form.type" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white" @change="handleTypeChange">
              <option value="EXPENSE">Despesa</option>
              <option value="INCOME">Receita</option>
              <option value="TRANSFER">Transferência</option>
              <option value="REFUND">Reembolso</option>
              <option value="DEBT_SETTLEMENT">Acerto Dívida</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1">Sentido</label>
            <select v-model="form.direction" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
              <option value="OUT">Saída (-)</option>
              <option value="IN">Entrada (+)</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1">Valor (€)</label>
            <input v-model="form.amountEuros" type="text" required placeholder="0.00" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">Descrição</label>
          <input v-model="form.description" type="text" required class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">Categoria (opcional)</label>
          <select v-model="form.category_id" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
            <option value="">Sem categoria (aplicar regras automáticas ao criar)</option>
            <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
          </select>
        </div>

        <div v-if="people.length > 0">
          <label class="block text-xs font-medium text-slate-600 mb-1">Perfil (Pessoa / Entidade — opcional)</label>
          <select v-model="form.person_id" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
            <option value="">Sem perfil associado</option>
            <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>

        <div v-if="tags.length > 0">
          <label class="block text-xs font-medium text-slate-600 mb-1.5">Tags</label>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="tag in tags"
              :key="tag.id"
              type="button"
              class="px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors"
              :class="form.tag_ids.includes(tag.id)
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'"
              @click="toggleTagId(tag.id)"
            >
              #{{ tag.name }}
            </button>
          </div>
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">Notas</label>
          <input v-model="form.notes" type="text" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50" @click="emit('close')">
            Cancelar
          </button>
          <button type="submit" class="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700">
            Guardar
          </button>
        </div>
      </form>
    </div>
  </div>
</template>