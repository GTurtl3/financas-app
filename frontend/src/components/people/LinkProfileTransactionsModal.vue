<script setup>
// Imports
import { computed, ref, watch } from 'vue';
import { Link2, Search } from 'lucide-vue-next';
import { personService } from '../../services/personService.js';
import { formatCents, formatDatePt, getTransactionTypeMeta } from '../../utils/formatters.js';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  person: { type: Object, default: null }
});
const emit = defineEmits(['close', 'linked']);

// Variables
const searchTerm = ref('');
const candidates = ref([]);
const selectedIds = ref([]);
const loading = ref(false);
const saving = ref(false);
const errorMessage = ref('');

const allSelected = computed(() =>
  candidates.value.length > 0 && candidates.value.every((t) => selectedIds.value.includes(t.id))
);

// Helper Methods
function toggleSelectAll() {
  if (allSelected.value) {
    selectedIds.value = [];
  } else {
    selectedIds.value = candidates.value.map((t) => t.id);
  }
}

function toggleRow(txId) {
  if (selectedIds.value.includes(txId)) {
    selectedIds.value = selectedIds.value.filter((id) => id !== txId);
  } else {
    selectedIds.value = [...selectedIds.value, txId];
  }
}

async function fetchCandidates() {
  if (!props.person) return;
  loading.value = true;
  errorMessage.value = '';
  selectedIds.value = [];
  try {
    candidates.value = await personService.getLinkableTransactions(
      props.person.id,
      searchTerm.value.trim()
    );
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    loading.value = false;
  }
}

function initModal() {
  const defaultTerm = props.person?.match_keywords
    ? props.person.match_keywords.split(',')[0].trim()
    : (props.person?.name || '');
  searchTerm.value = defaultTerm;
  fetchCandidates();
}

// Main Logic
async function handleLinkSelected() {
  if (!props.person || selectedIds.value.length === 0) return;
  saving.value = true;
  errorMessage.value = '';
  try {
    const res = await personService.linkTransactions(props.person.id, selectedIds.value);
    emit('linked', res.linkedCount);
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    saving.value = false;
  }
}

// Lifecycle
watch(() => props.open, (isOpen) => {
  if (isOpen) initModal();
});
</script>

<template>
  <div v-if="open && person" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
    <div class="w-full max-w-4xl rounded-2xl bg-white p-6 shadow-xl space-y-4 max-h-[90vh] flex flex-col">
      <div class="flex items-center justify-between gap-4">
        <div>
          <h2 class="text-lg font-bold text-slate-900">Associar Movimentos a {{ person.name }}</h2>
          <p class="text-xs text-slate-500 mt-0.5">
            Associa pagamentos, salários ou movimentos normais diretamente a este perfil (sem criar dívidas).
          </p>
        </div>
        <button type="button" class="text-slate-400 hover:text-slate-600" @click="emit('close')">✕</button>
      </div>

      <div class="flex gap-2">
        <input
          v-model="searchTerm"
          type="text"
          placeholder="Pesquisar por descrição (ou deixa vazio para ver todos os não associados)..."
          class="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
          @keyup.enter="fetchCandidates"
        />
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
          @click="fetchCandidates"
        >
          <Search class="w-3.5 h-3.5" />
          Procurar
        </button>
      </div>

      <div v-if="errorMessage" class="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700">
        {{ errorMessage }}
      </div>

      <div v-if="candidates.length > 0" class="flex items-center justify-between text-xs text-slate-600">
        <span>{{ candidates.length }} movimento(s) disponível(is) · Selecionados: <strong>{{ selectedIds.length }}</strong></span>
        <button type="button" class="font-medium text-indigo-600 hover:underline" @click="toggleSelectAll">
          {{ allSelected ? 'Limpar Seleção' : 'Selecionar Todos' }}
        </button>
      </div>

      <div class="flex-1 overflow-y-auto border border-slate-200 rounded-xl">
        <div v-if="loading" class="p-8 text-sm text-slate-500 text-center">A procurar movimentos...</div>
        <div v-else-if="candidates.length === 0" class="p-8 text-sm text-slate-500 text-center">
          Nenhum movimento livre encontrado para esta pesquisa. Experimenta limpar a pesquisa.
        </div>

        <table v-else class="w-full text-left text-sm">
          <thead class="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500 sticky top-0">
            <tr>
              <th class="px-3 py-2.5 w-10">
                <input type="checkbox" :checked="allSelected" class="rounded border-slate-300" @change="toggleSelectAll" />
              </th>
              <th class="px-3 py-2.5">Data</th>
              <th class="px-3 py-2.5">Descrição</th>
              <th class="px-3 py-2.5">Conta</th>
              <th class="px-3 py-2.5">Tipo</th>
              <th class="px-3 py-2.5 text-right">Valor</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr
              v-for="tx in candidates"
              :key="tx.id"
              class="hover:bg-slate-50 cursor-pointer"
              @click="toggleRow(tx.id)"
            >
              <td class="px-3 py-2.5" @click.stop>
                <input
                  type="checkbox"
                  :checked="selectedIds.includes(tx.id)"
                  class="rounded border-slate-300 text-emerald-600"
                  @change="toggleRow(tx.id)"
                />
              </td>
              <td class="px-3 py-2.5 whitespace-nowrap text-xs text-slate-600">{{ formatDatePt(tx.date) }}</td>
              <td class="px-3 py-2.5 text-xs font-medium text-slate-900 max-w-xs truncate" :title="tx.description">
                {{ tx.description }}
              </td>
              <td class="px-3 py-2.5 text-xs text-slate-500">{{ tx.account_name }}</td>
              <td class="px-3 py-2.5">
                <span class="px-2 py-0.5 rounded-full text-[11px] font-medium border" :class="getTransactionTypeMeta(tx.type).badgeClass">
                  {{ getTransactionTypeMeta(tx.type).label }}
                </span>
              </td>
              <td class="px-3 py-2.5 text-right text-xs font-bold whitespace-nowrap" :class="tx.amount >= 0 ? 'text-emerald-600' : 'text-slate-900'">
                {{ formatCents(tx.amount) }}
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
          :disabled="saving || selectedIds.length === 0"
          class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          @click="handleLinkSelected"
        >
          <Link2 class="w-4 h-4" />
          {{ saving ? 'A associar...' : `Associar Selecionados (${selectedIds.length})` }}
        </button>
      </div>
    </div>
  </div>
</template>