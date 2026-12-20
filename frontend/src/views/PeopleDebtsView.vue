<script setup>
// Imports
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { computed, onMounted, ref } from 'vue';
import { UserPlus, Sparkles } from 'lucide-vue-next';
import { personService } from '../services/personService.js';
import { debtService } from '../services/debtService.js';
import { transactionService } from '../services/transactionService.js';
import { accountService } from '../services/accountService.js';
import { categoryService } from '../services/categoryService.js';
import { formatCents } from '../utils/formatters.js';
import PersonFormModal from '../components/people/PersonFormModal.vue';
import AvulsaDebtModal from '../components/people/AvulsaDebtModal.vue';
import SettlementFormModal from '../components/people/SettlementFormModal.vue';
import PersonDetailPanel from '../components/people/PersonDetailPanel.vue';
import DiscoverProfilesModal from '../components/people/DiscoverProfilesModal.vue';
import LinkProfileTransactionsModal from '../components/people/LinkProfileTransactionsModal.vue';
import TransactionFormModal from '../components/transactions/TransactionFormModal.vue';
import { useModalSubmission } from '../composables/useModalSubmission.js';

// Variables
const people = ref([]);
const accounts = ref([]);
const categories = ref([]);
const typeFilter = ref('ALL'); // 'ALL' | 'PERSON' | 'ENTITY'
const selectedPersonId = ref(null);
const selectedPersonDetail = ref(null);
const loadingList = ref(false);
const errorMessage = ref('');
const feedbackMessage = ref('');

const showPersonModal = ref(false);
const editingPerson = ref(null);
const showDebtModal = ref(false);
const showSettlementModal = ref(false);
const showDiscoverModal = ref(false);
const showLinkTxModal = ref(false);
const showEditTxModal = ref(false);
const editingTx = ref(null);
const preselectedTx = ref(null);
const preselectedDebtId = ref(null);

// Submissão dos modais: busy bloqueia duplo-submit e o erro fica no modal.
const { busy: personBusy, error: personSubmitError, run: runPersonSave, reset: resetPersonSave } = useModalSubmission();
const { busy: debtBusy, error: debtSubmitError, run: runDebtSave, reset: resetDebtSave } = useModalSubmission();
const { busy: settlementBusy, error: settlementSubmitError, run: runSettlementSave, reset: resetSettlementSave } = useModalSubmission();
const { busy: editTxBusy, error: editTxSubmitError, run: runEditTxSave, reset: resetEditTxSave } = useModalSubmission();

const filteredPeople = computed(() => {
  if (typeFilter.value === 'ALL') return people.value;
  return people.value.filter((p) => (p.type || 'PERSON') === typeFilter.value);
});

const openDebtsForSelected = computed(() =>
  (selectedPersonDetail.value?.debts || []).filter((d) => d.status !== 'SETTLED')
);

// Helper Methods
function showTemporaryFeedback(message) {
  feedbackMessage.value = message;
  setTimeout(() => { feedbackMessage.value = ''; }, 5000);
}

function getSidebarSummaryValue(person) {
  if (person.type === 'ENTITY' && person.net_balance === 0) {
    return person.total_received - person.total_spent;
  }
  return person.net_balance;
}

async function loadReferenceData() {
  const [accList, catList] = await Promise.all([
    accountService.getAll(),
    categoryService.getAll()
  ]);
  accounts.value = accList;
  categories.value = catList;
}

async function loadPeople(keepSelection = true) {
  loadingList.value = true;
  errorMessage.value = '';
  try {
    people.value = await personService.getAll();
    if (!keepSelection || !selectedPersonId.value) {
      selectedPersonId.value = filteredPeople.value[0]?.id || people.value[0]?.id || null;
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
  await runPersonSave(async () => {
    if (id) {
      await personService.update(id, payload);
    } else {
      const created = await personService.create(payload);
      selectedPersonId.value = created.id;
    }
    showPersonModal.value = false;
    await loadPeople(true);
  });
}

async function handleDeletePerson(person) {
  if (!window.confirm(t('Eliminar "{0}" e todo o histórico de dívidas associado?', [person.name]))) return;
  try {
    await personService.remove(person.id);
    selectedPersonId.value = null;
    await loadPeople(false);
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function handleTransactionsLinked(linkedCount) {
  showLinkTxModal.value = false;
  await loadPeople(true);
  showTemporaryFeedback(t('Associado(s) {0} movimento(s) diretamente a {1}.', [linkedCount, selectedPersonDetail.value?.name]));
}

function openEditLinkedTransaction(tx) {
  editingTx.value = tx;
  showEditTxModal.value = true;
}

async function handleSaveEditedTransaction({ id, payload }) {
  const saved = await runEditTxSave(async () => {
    await transactionService.update(id, payload);
    showEditTxModal.value = false;
    await loadPeople(true);
  });
  if (saved) showTemporaryFeedback(t('Movimento atualizado com sucesso.'));
}

async function handleUnlinkTransaction(tx) {
  if (!window.confirm(t('Desassociar "{0}" deste perfil? (O movimento não será apagado.)', [tx.description]))) return;
  errorMessage.value = '';
  try {
    await transactionService.bulkUpdate({ ids: [tx.id], person_id: null });
    await loadPeople(true);
    showTemporaryFeedback(t('Movimento desassociado do perfil.'));
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function handleSaveAvulsaDebt(payload) {
  await runDebtSave(async () => {
    await debtService.createAvulsa(payload);
    showDebtModal.value = false;
    await loadPeople(true);
  });
}

function openSettlementModal({ tx = null, debtId = null } = {}) {
  preselectedTx.value = tx;
  preselectedDebtId.value = debtId;
  showSettlementModal.value = true;
}

async function handleSaveSettlement(payload) {
  await runSettlementSave(async () => {
    await debtService.createSettlement(payload);
    showSettlementModal.value = false;
    await loadPeople(true);
  });
}

async function handleBulkAcceptSuggestions(transactionIds) {
  if (!selectedPersonDetail.value || transactionIds.length === 0) return;
  errorMessage.value = '';
  try {
    const res = await debtService.createBulkSettlements(selectedPersonDetail.value.id, transactionIds);
    await loadPeople(true);
    showTemporaryFeedback(t('Registado(s) {0} acerto(s) em lote para {1}.', [res.createdCount, selectedPersonDetail.value.name]));
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function handleDeleteDebt(debt) {
  if (!window.confirm(t('Eliminar a dívida "{0}"?', [debt.description]))) return;
  try {
    await debtService.remove(debt.id);
    await loadPeople(true);
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function handleDeleteSettlement(settlement) {
  if (!window.confirm(t('Desfazer este acerto de contas?'))) return;
  try {
    await debtService.removeSettlement(settlement.id);
    await loadPeople(true);
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function handleProfilesDiscovered(createdCount) {
  showDiscoverModal.value = false;
  await loadPeople(true);
  showTemporaryFeedback(t('Criado(s) {0} novo(s) perfil(is) a partir dos movimentos.', [createdCount]));
}

// Lifecycle
onMounted(async () => {
  await Promise.all([loadReferenceData(), loadPeople(false)]);
});
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold text-ink">{{ t('Pessoas & Entidades') }}</h1>
        <p class="text-sm text-muted">{{ t('Saldos, acertos de dívidas e movimentos associados diretamente') }}</p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-accent-line bg-accent-soft px-4 py-2 text-sm font-medium text-accent hover:bg-accent-soft"
          @click="showDiscoverModal = true"
        >
          <Sparkles class="w-4 h-4" />
{{ t('Detetar nos Movimentos') }} </button>

        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover"
          @click="openCreatePerson"
        >
          <UserPlus class="w-4 h-4" />
{{ t('Novo Perfil') }} </button>
      </div>
    </div>

    <div v-if="feedbackMessage" class="rounded-lg bg-positive-soft border border-positive-line p-3 text-sm text-positive-strong" role="status">
      {{ feedbackMessage }}
    </div>

    <div v-if="errorMessage" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-sm text-negative" role="alert">
      {{ errorMessage }}
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <!-- Lista Lateral de Perfis -->
      <div class="lg:col-span-4 bg-surface rounded-xl border border-line shadow-sm overflow-hidden">
        <div class="px-4 py-3 border-b border-line space-y-2">
          <div class="text-xs font-semibold uppercase text-muted">
{{ t('Perfis (') }}{{ filteredPeople.length }})
          </div>
          <div class="grid grid-cols-3 gap-1 bg-surface-2 p-1 rounded-lg text-xs font-medium">
            <button
              type="button"
              class="py-1 rounded-md transition-colors"
              :class="typeFilter === 'ALL' ? 'bg-surface text-ink shadow-sm' : 'text-ink-2'"
              @click="typeFilter = 'ALL'"
            >
{{ t('Todos') }} </button>
            <button
              type="button"
              class="py-1 rounded-md transition-colors"
              :class="typeFilter === 'PERSON' ? 'bg-surface text-ink shadow-sm' : 'text-ink-2'"
              @click="typeFilter = 'PERSON'"
            >
{{ t('Pessoas') }} </button>
            <button
              type="button"
              class="py-1 rounded-md transition-colors"
              :class="typeFilter === 'ENTITY' ? 'bg-surface text-ink shadow-sm' : 'text-ink-2'"
              @click="typeFilter = 'ENTITY'"
            >
{{ t('Entidades') }} </button>
          </div>
        </div>

        <div v-if="loadingList && people.length === 0" class="p-4 text-sm text-muted">{{ t('A carregar...') }}</div>
        <div v-else-if="filteredPeople.length === 0" class="p-5 text-sm text-muted text-center">
{{ t('Nenhum perfil neste filtro. Usa "Detetar nos Movimentos" ou cria manualmente.') }} </div>

        <div v-else class="divide-y divide-line max-h-[65vh] overflow-y-auto">
          <button
            v-for="p in filteredPeople"
            :key="p.id"
            type="button"
            class="w-full px-4 py-3 text-left flex items-center justify-between gap-2 transition-colors"
            :class="selectedPersonId === p.id ? 'bg-positive-soft' : 'hover:bg-surface-2'"
            @click="loadPersonDetail(p.id)"
          >
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <p class="text-sm font-semibold text-ink truncate">{{ p.name }}</p>
                <span
                  class="px-1.5 py-0.5 rounded text-xs font-semibold shrink-0"
                  :class="p.type === 'ENTITY' ? 'bg-warning-soft text-warning-ink' : 'bg-info-soft text-info-ink'"
                >
                  {{ p.type === 'ENTITY' ? t('Entidade') : t('Pessoa') }}
                </span>
              </div>
              <p class="text-xs text-muted truncate mt-0.5">
                {{ p.linked_count > 0 ? `${p.linked_count} mov. associado(s)` : (p.match_keywords || t('Sem palavras-chave')) }}
              </p>
            </div>
            <span
              class="text-xs font-bold whitespace-nowrap"
              :class="getSidebarSummaryValue(p) > 0 ? 'text-positive' : getSidebarSummaryValue(p) < 0 ? 'text-negative' : 'text-muted'"
            >
              {{ formatCents(getSidebarSummaryValue(p)) }}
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
          @open-link-transactions="showLinkTxModal = true"
          @edit-transaction="openEditLinkedTransaction"
          @unlink-transaction="handleUnlinkTransaction"
          @new-debt="showDebtModal = true"
          @new-settlement="openSettlementModal()"
          @settle-debt="openSettlementModal({ debtId: $event.id })"
          @accept-suggestion="openSettlementModal({ tx: $event })"
          @accept-bulk-suggestions="handleBulkAcceptSuggestions"
          @delete-debt="handleDeleteDebt"
          @delete-settlement="handleDeleteSettlement"
        />
        <div v-else class="bg-surface rounded-xl border border-line p-8 text-center text-sm text-muted">
{{ t('Seleciona um perfil à esquerda para ver o detalhe, movimentos associados e histórico.') }} </div>
      </div>
    </div>

    <PersonFormModal
      :open="showPersonModal"
      :person="editingPerson"
      :busy="personBusy"
      :submit-error="personSubmitError"
      @close="showPersonModal = false; resetPersonSave()"
      @save="handleSavePerson"
    />

    <AvulsaDebtModal
      :open="showDebtModal"
      :person="selectedPersonDetail"
      :busy="debtBusy"
      :submit-error="debtSubmitError"
      @close="showDebtModal = false; resetDebtSave()"
      @save="handleSaveAvulsaDebt"
    />

    <SettlementFormModal
      :open="showSettlementModal"
      :person="selectedPersonDetail"
      :open-debts="openDebtsForSelected"
      :preselected-transaction="preselectedTx"
      :preselected-debt-id="preselectedDebtId"
      :busy="settlementBusy"
      :submit-error="settlementSubmitError"
      @close="showSettlementModal = false; resetSettlementSave()"
      @save="handleSaveSettlement"
    />

    <DiscoverProfilesModal
      :open="showDiscoverModal"
      @close="showDiscoverModal = false"
      @created="handleProfilesDiscovered"
    />

    <LinkProfileTransactionsModal
      :open="showLinkTxModal"
      :person="selectedPersonDetail"
      @close="showLinkTxModal = false"
      @linked="handleTransactionsLinked"
    />

    <TransactionFormModal
      :open="showEditTxModal"
      :transaction="editingTx"
      :accounts="accounts"
      :categories="categories"
      :busy="editTxBusy"
      :submit-error="editTxSubmitError"
      @close="showEditTxModal = false; resetEditTxSave()"
      @save="handleSaveEditedTransaction"
    />
  </div>
</template>