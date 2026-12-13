<script setup>
// Imports
import { computed, ref, watch } from 'vue';
import { Sparkles, UserCheck } from 'lucide-vue-next';
import { personService } from '../../services/personService.js';
import { formatCents } from '../../utils/formatters.js';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false }
});
const emit = defineEmits(['close', 'created']);

// Variables
const loading = ref(false);
const saving = ref(false);
const errorMessage = ref('');
const candidates = ref([]);

const selectedItems = computed(() =>
  candidates.value
    .filter((c) => c.selected && c.name.trim())
    .map((c) => ({ name: c.name.trim(), type: c.type }))
);

// Helper Methods
function decorateCandidate(candidate) {
  return {
    ...candidate,
    selected: candidate.suggestedType === 'PERSON',
    type: candidate.suggestedType
  };
}

function selectOnlyPeople() {
  candidates.value.forEach((c) => { c.selected = c.type === 'PERSON'; });
}

function selectAll() {
  candidates.value.forEach((c) => { c.selected = true; });
}

function clearAll() {
  candidates.value.forEach((c) => { c.selected = false; });
}

async function loadCandidates() {
  loading.value = true;
  errorMessage.value = '';
  try {
    const res = await personService.discover();
    candidates.value = res.candidates.map(decorateCandidate);
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    loading.value = false;
  }
}

// Main Logic
async function handleCreateSelected() {
  if (selectedItems.value.length === 0) return;
  saving.value = true;
  errorMessage.value = '';

  try {
    const res = await personService.bulkCreate(selectedItems.value);
    emit('created', res.createdCount);
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    saving.value = false;
  }
}

// Lifecycle
watch(() => props.open, (isOpen) => {
  if (isOpen) loadCandidates();
});
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
    <div class="w-full max-w-4xl rounded-2xl bg-white p-6 shadow-xl space-y-4 max-h-[90vh] flex flex-col">
      <div class="flex items-center justify-between gap-4">
        <div class="flex items-center gap-2.5">
          <div class="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <Sparkles class="w-5 h-5" />
          </div>
          <div>
            <h2 class="text-lg font-bold text-slate-900">Detetar Pessoas & Entidades nos Movimentos</h2>
            <p class="text-xs text-slate-500">
              Perfis extraídos automaticamente dos extratos (nomes já existentes são ignorados).
            </p>
          </div>
        </div>
        <button type="button" class="text-slate-400 hover:text-slate-600" @click="emit('close')">✕</button>
      </div>

      <div v-if="errorMessage" class="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700">
        {{ errorMessage }}
      </div>

      <div v-if="!loading && candidates.length > 0" class="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span class="text-slate-600">
          Encontrados <strong>{{ candidates.length }}</strong> candidatos · Selecionados: <strong>{{ selectedItems.length }}</strong>
        </span>
        <div class="flex gap-2">
          <button type="button" class="rounded-md border border-slate-300 px-2.5 py-1 text-slate-700 hover:bg-slate-50" @click="selectOnlyPeople">
            Só Pessoas
          </button>
          <button type="button" class="rounded-md border border-slate-300 px-2.5 py-1 text-slate-700 hover:bg-slate-50" @click="selectAll">
            Selecionar Todos
          </button>
          <button type="button" class="rounded-md border border-slate-300 px-2.5 py-1 text-slate-700 hover:bg-slate-50" @click="clearAll">
            Limpar
          </button>
        </div>
      </div>

      <div class="flex-1 overflow-y-auto border border-slate-200 rounded-xl">
        <div v-if="loading" class="p-8 text-sm text-slate-500 text-center">
          A analisar descrições dos movimentos...
        </div>

        <div v-else-if="candidates.length === 0" class="p-8 text-sm text-slate-500 text-center">
          Nenhum novo perfil detetado (todos os candidatos já existem ou não há repetições suficientes).
        </div>

        <table v-else class="w-full text-left text-sm">
          <thead class="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500 sticky top-0">
            <tr>
              <th class="px-3 py-2.5 w-10"></th>
              <th class="px-3 py-2.5">Nome do Perfil</th>
              <th class="px-3 py-2.5">Tipo</th>
              <th class="px-3 py-2.5 text-center">Mov.</th>
              <th class="px-3 py-2.5 text-right">Total</th>
              <th class="px-3 py-2.5">Exemplo no Extrato</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="(cand, idx) in candidates" :key="idx" class="hover:bg-slate-50">
              <td class="px-3 py-2.5">
                <input v-model="cand.selected" type="checkbox" class="rounded border-slate-300 text-emerald-600" />
              </td>
              <td class="px-3 py-2.5">
                <input
                  v-model="cand.name"
                  type="text"
                  class="w-full min-w-[170px] rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium"
                />
              </td>
              <td class="px-3 py-2.5">
                <select v-model="cand.type" class="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs">
                  <option value="PERSON">Pessoa</option>
                  <option value="ENTITY">Entidade</option>
                </select>
              </td>
              <td class="px-3 py-2.5 text-center text-xs font-semibold text-slate-700">
                {{ cand.count }}
              </td>
              <td class="px-3 py-2.5 text-right text-xs font-semibold whitespace-nowrap" :class="cand.totalAmount >= 0 ? 'text-emerald-600' : 'text-slate-900'">
                {{ formatCents(cand.totalAmount) }}
              </td>
              <td class="px-3 py-2.5 text-xs text-slate-400 max-w-[220px] truncate" :title="cand.sampleDescription">
                {{ cand.sampleDescription }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="flex justify-end gap-2">
        <button type="button" class="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700" @click="emit('close')">
          Cancelar
        </button>
        <button
          type="button"
          :disabled="saving || selectedItems.length === 0"
          class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          @click="handleCreateSelected"
        >
          <UserCheck class="w-4 h-4" />
          {{ saving ? 'A criar...' : `Criar Perfis Selecionados (${selectedItems.length})` }}
        </button>
      </div>
    </div>
  </div>
</template>