<script setup>
// Imports
import { computed, onMounted, ref } from 'vue';
import { UserPlus } from 'lucide-vue-next';
import { personService } from '../services/personService.js';
import { debtService } from '../services/debtService.js';
import { formatCents } from '../utils/formatters.js';
import PersonFormModal from '../components/people/PersonFormModal.vue';
import AvulsaDebtModal from '../components/people/AvulsaDebtModal.vue';
import SettlementFormModal from '../components/people/SettlementFormModal.vue';
import PersonDetailPanel from '../components/people/PersonDetailPanel.vue';

// Variables
const people = ref([]);
const selectedPersonId = ref(null);
const selectedPersonDetail = ref(null);
const loadingList = ref(false);
const errorMessage = ref('');

const showPersonModal = ref(false);
const editingPerson = ref(null);
const showDebtModal = ref(false);
const showSettlementModal = ref(false);
const preselectedTx = ref(null);
const preselectedDebtId = ref(null);

const openDebtsForSelected = computed(() =>
  (selectedPersonDetail.value?.debts || []).filter((d) => d.status !== 'SETTLED')
);

// Helper Methods
async function loadPeople(keepSelection = true) {
  loadingList.value = true;
  errorMessage.value = '';
  try {
    people.value = await personService.getAll();
    if (!keepSelection || !selectedPersonId.value) {
      selectedPersonId.value = people.value[0]?.id || null;
    }
    if (selectedPersonId.value) {
      await loadPersonDetail(selectedPersonId.value);
    } else {
      selectedPersonDetail.value = null;
    }
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    loadingList.value = false;
  }
}

async function loadPersonDetail(personId) {
  selectedPersonId.value = personId;
  selectedPersonDetail.value = await personService.getOne(personId);
}

// Main Logic
function openCreatePerson() {
  editingPerson.value = null;
  showPersonModal.value = true;
}

function openEditPerson(person) {
  editingPerson.value = person;
  showPersonModal.value = true;
}

async function handleSavePerson({ id, payload }) {
  errorMessage.value = '';
  try {
    if (id) {
      await personService.update(id, payload);
    } else {
      const created = await personService.create(payload);
      selectedPersonId.value = created.id;
    }
    showPersonModal.value = false;
    await loadPeople(true);
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function handleDeletePerson(person) {
  if (!window.confirm(`Eliminar "${person.name}" e todo o histórico de dívidas associado?`)) return;
  try {
    await personService.remove(person.id);
    selectedPersonId.value = null;
    await loadPeople(false);
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function handleSaveAvulsaDebt(payload) {
  errorMessage.value = '';
  try {
    await debtService.createAvulsa(payload);
    showDebtModal.value = false;
    await loadPeople(true);
  } catch (error) {
    errorMessage.value = error.message;
  }
}

function openSettlementModal({ tx = null, debtId = null } = {}) {
  preselectedTx.value = tx;
  preselectedDebtId.value = debtId;
  showSettlementModal.value = true;
}

async function handleSaveSettlement(payload) {
  errorMessage.value = '';
  try {
    await debtService.createSettlement(payload);
    showSettlementModal.value = false;
    await loadPeople(true);
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function handleDeleteDebt(debt) {
  if (!window.confirm(`Eliminar a dívida "${debt.description}"?`)) return;
  try {
    await debtService.remove(debt.id);
    await loadPeople(true);
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function handleDeleteSettlement(settlement) {
  if (!window.confirm('Desfazer este acerto de contas?')) return;
  try {
    await debtService.removeSettlement(settlement.id);
    await loadPeople(true);
  } catch (error) {
    errorMessage.value = error.message;
  }
}

// Lifecycle
onMounted(() => loadPeople(false));
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold text-slate-900">Pessoas & Dívidas</h1>
        <p class="text-sm text-slate-500">Saldos por pessoa, acertos em dinheiro/banco e sugestões automáticas</p>
      </div>

      <button
        type="button"
        class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
        @click="openCreatePerson"
      >
        <UserPlus class="w-4 h-4" />
        Nova Pessoa
      </button>
    </div>

    <div v-if="errorMessage" class="rounded-lg bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">
      {{ errorMessage }}
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <!-- Lista Lateral de Pessoas -->
      <div class="lg:col-span-4 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div class="px-4 py-3 border-b border-slate-200 text-xs font-semibold uppercase text-slate-500">
          Contactos ({{ people.length }})
        </div>

        <div v-if="loadingList && people.length === 0" class="p-4 text-sm text-slate-500">A carregar...</div>
        <div v-else-if="people.length === 0" class="p-5 text-sm text-slate-500 text-center">
          Cria a primeira pessoa para começar a gerir dívidas e sugestões.
        </div>

        <div v-else class="divide-y divide-slate-100">
          <button
            v-for="p in people"
            :key="p.id"
            type="button"
            class="w-full px-4 py-3 text-left flex items-center justify-between gap-2 transition-colors"
            :class="selectedPersonId === p.id ? 'bg-emerald-50' : 'hover:bg-slate-50'"
            @click="loadPersonDetail(p.id)"
          >
            <div class="min-w-0">
              <p class="text-sm font-semibold text-slate-900 truncate">{{ p.name }}</p>
              <p v-if="p.match_keywords" class="text-[11px] text-slate-400 truncate">{{ p.match_keywords }}</p>
            </div>
            <span
              class="text-xs font-bold whitespace-nowrap"
              :class="p.net_balance > 0 ? 'text-emerald-600' : p.net_balance < 0 ? 'text-rose-600' : 'text-slate-400'"
            >
              {{ formatCents(p.net_balance) }}
            </span>
          </button>
        </div>
      </div>

      <!-- Painel Detalhado -->
      <div class="lg:col-span-8">
        <PersonDetailPanel
          v-if="selectedPersonDetail"
          :person="selectedPersonDetail"
          @edit-person="openEditPerson"
          @delete-person="handleDeletePerson"
          @new-debt="showDebtModal = true"
          @new-settlement="openSettlementModal()"
          @settle-debt="openSettlementModal({ debtId: $event.id })"
          @accept-suggestion="openSettlementModal({ tx: $event })"
          @delete-debt="handleDeleteDebt"
          @delete-settlement="handleDeleteSettlement"
        />
        <div v-else class="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Seleciona uma pessoa à esquerda para ver o detalhe, histórico e sugestões automáticas.
        </div>
      </div>
    </div>

    <PersonFormModal
      :open="showPersonModal"
      :person="editingPerson"
      @close="showPersonModal = false"
      @save="handleSavePerson"
    />

    <AvulsaDebtModal
      :open="showDebtModal"
      :person="selectedPersonDetail"
      @close="showDebtModal = false"
      @save="handleSaveAvulsaDebt"
    />

    <SettlementFormModal
      :open="showSettlementModal"
      :person="selectedPersonDetail"
      :open-debts="openDebtsForSelected"
      :preselected-transaction="preselectedTx"
      :preselected-debt-id="preselectedDebtId"
      @close="showSettlementModal = false"
      @save="handleSaveSettlement"
    />
  </div>
</template>