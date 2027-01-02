<script setup>
// Imports
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { UserPlus, Sparkles } from 'lucide-vue-next';
import { personService } from '../services/personService.js';
import { transactionService } from '../services/transactionService.js';
import { accountService } from '../services/accountService.js';
import { categoryService } from '../services/categoryService.js';
import { formatCents, maskSensitiveText } from '../utils/formatters.js';
import { usePrivacyMode } from '../composables/usePrivacyMode.ts';
const { privacyMasked } = usePrivacyMode();
import PersonFormModal from '../components/people/PersonFormModal.vue';
import AvulsaDebtModal from '../components/people/AvulsaDebtModal.vue';
import SettlementFormModal from '../components/people/SettlementFormModal.vue';
import PersonDetailPanel from '../components/people/PersonDetailPanel.vue';
import DiscoverProfilesModal from '../components/people/DiscoverProfilesModal.vue';
import ProfileCleanupModal from '../components/people/ProfileCleanupModal.vue';
import CompanyLookupModal from '../components/people/CompanyLookupModal.vue';
import LinkProfileTransactionsModal from '../components/people/LinkProfileTransactionsModal.vue';
import TransactionFormModal from '../components/transactions/TransactionFormModal.vue';
import { useModalSubmission } from '../composables/useModalSubmission.js';
import { createRequestSequencer } from '../utils/requestSequence.js';
import { useActionBusy } from '../composables/useActionBusy.js';
import { useListControls } from '../composables/useListControls.js';
import { usePeopleDebtActions } from '../composables/usePeopleDebtActions.js';
import ListControls from '../components/layout/ListControls.vue';
import PageHeader from '../components/layout/PageHeader.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiActionsMenu from '../components/ui/UiActionsMenu.vue';
import UiAlert from '../components/ui/UiAlert.vue';
import UiBadge from '../components/ui/UiBadge.vue';
import UiCard from '../components/ui/UiCard.vue';
import UiSegmentedControl from '../components/ui/UiSegmentedControl.vue';
import UiLoadingState from '../components/ui/UiLoadingState.vue';
import UiEmptyState from '../components/ui/UiEmptyState.vue';
import { confirmDanger, confirmDialog } from '../services/confirmDialog.js';

// Variables
const people = ref([]);
const accounts = ref([]);
const categories = ref([]);
const typeFilter = ref('ALL'); // 'ALL' | 'PERSON' | 'ENTITY'
const selectedPersonId = ref(null);
const selectedPersonDetail = ref(null);
const loadingList = ref(true);
const errorMessage = ref('');
const feedbackMessage = ref('');

const showPersonModal = ref(false);
const editingPerson = ref(null);
const showDebtModal = ref(false);
const showSettlementModal = ref(false);
const showDiscoverModal = ref(false);
const showCleanupModal = ref(false);
const showCompanyLookup = ref(false);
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

const emptyFilterTitle = 'Nenhum perfil neste filtro. Usa "Detetar nos Movimentos" ou cria manualmente.';
const filteredPeople = computed(() => {
  if (typeFilter.value === 'ALL') return people.value;
  return people.value.filter((p) => (p.type || 'PERSON') === typeFilter.value);
});
const peopleSortOptions = [
  { value: 'name', label: 'Nome', get: (person) => person.name },
  { value: 'balance', label: 'Saldo (desde sempre)', get: (person) => getSidebarSummaryValue(person) },
  { value: 'linked', label: 'Movimentos associados', get: (person) => person.linked_count || 0 }
];
const { query: peopleQuery, sortValue: peopleSort, sortDir: peopleSortDir, page: peoplePage, visibleRows: visiblePeople, totalFiltered: peopleTotal, totalPages: peoplePages, toggleSortDir: togglePeopleSortDir } =
  useListControls(filteredPeople, { searchText: (person) => `${person.name} ${person.match_keywords || ''}`, sortOptions: peopleSortOptions, pageSize: 20 });
const { isBusy, run: runBusy } = useActionBusy();

const openDebtsForSelected = computed(() =>
  (selectedPersonDetail.value?.debts || []).filter((d) => d.status !== 'SETTLED')
);

// Helper Methods
let feedbackTimer = null;
function showTemporaryFeedback(message) {
  feedbackMessage.value = message;
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => { feedbackMessage.value = ''; }, 5000);
}
// Definição do valor na lista: saldo de dívidas, exceto entidade sem
// dívidas onde é fluxo recebido − gasto. Ambos desde sempre.
function sidebarValueLabel(person) {
  return person.type === 'ENTITY' && person.net_balance === 0
    ? t('Fluxo recebido − gasto, desde sempre')
    : t('Saldo de dívidas, desde sempre');
}

function profileSecondaryLine(person) {
  const count = person.linked_count || 0;
  const keywords = String(person.match_keywords || '').trim();
  const distinct = keywords && keywords.toLowerCase() !== String(person.name).trim().toLowerCase();
  return distinct
    ? t('{0} mov. associado(s) · {1}', [count, maskSensitiveText(keywords)])
    : t('{0} mov. associado(s)', [count]);
}

function getSidebarSummaryValue(person) {
  if (person.type === 'ENTITY' && person.net_balance === 0) {
    return person.total_received - person.total_spent;
  }
  return person.net_balance;
}

async function loadReferenceData() {
  try {
    const [accList, catList] = await Promise.all([
      accountService.getAll(),
      categoryService.getAll()
    ]);
    accounts.value = accList;
    categories.value = catList;
  } catch (error) {
    errorMessage.value = t('Não foi possível carregar contas/categorias: {0}', [error.message]);
  }
}

const peopleSeq = createRequestSequencer();
async function loadPeople(keepSelection = true) {
  const token = peopleSeq.next();
  loadingList.value = true;
  errorMessage.value = '';
  try {
    const list = await personService.getAll();
    if (!peopleSeq.isCurrent(token)) return;
    people.value = list;
    const selectionValid = selectedPersonId.value
      && list.some((person) => person.id === selectedPersonId.value);
    if (!keepSelection || !selectionValid) {
      selectedPersonId.value = filteredPeople.value[0]?.id || people.value[0]?.id || null;
      selectedPersonDetail.value = null;
      errorMessage.value = '';
    }
    if (selectedPersonId.value) {
      await loadPersonDetail(selectedPersonId.value);
    } else {
      selectedPersonDetail.value = null;
    }
  } catch (error) {
    if (peopleSeq.isCurrent(token)) errorMessage.value = error.message;
  } finally {
    if (peopleSeq.isCurrent(token)) loadingList.value = false;
  }
}

const detailSeq = createRequestSequencer();
async function loadPersonDetail(personId) {
  selectedPersonId.value = personId;
  if (selectedPersonDetail.value?.id !== personId) selectedPersonDetail.value = null;
  errorMessage.value = '';
  const token = detailSeq.next();
  try {
    const detail = await personService.getOne(personId);
    if (!detailSeq.isCurrent(token)) return;
    selectedPersonDetail.value = detail;
  } catch (error) {
    if (!detailSeq.isCurrent(token)) return;
    // Seleção inválida/apagada: nunca manter detalhe antigo sob o erro.
    selectedPersonDetail.value = null;
    if (error.status === 404 || /não encontrad/i.test(error.message || '')) {
      people.value = people.value.filter((person) => person.id !== personId);
      selectedPersonId.value = null;
    }
    errorMessage.value = error.message;
  }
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
  if (!await confirmDanger(t('Eliminar "{0}" e todo o histórico de dívidas associado?', [person.name]))) return;
  errorMessage.value = '';
  await runBusy(`person-delete:${person.id}`, async () => {
    try {
      await personService.remove(person.id);
      selectedPersonId.value = null;
      await loadPeople(false);
    } catch (error) {
      errorMessage.value = error.message;
    }
  });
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
  if (!await confirmDialog(t('Desassociar "{0}" deste perfil? (O movimento não será apagado.)', [maskSensitiveText(tx.description)]))) return;
  errorMessage.value = '';
  await runBusy(`unlink:${tx.id}`, async () => {
    try {
      await transactionService.bulkUpdate({ ids: [tx.id], person_id: null });
      await loadPeople(true);
      showTemporaryFeedback(t('Movimento desassociado do perfil.'));
    } catch (error) {
      errorMessage.value = error.message;
    }
  });
}

async function handleProfilesDiscovered(createdCount) {
  showDiscoverModal.value = false;
  await loadPeople(true);
  showTemporaryFeedback(t('Criado(s) {0} novo(s) perfil(is) a partir dos movimentos.', [createdCount]));
}

const {
  handleSaveAvulsaDebt, openSettlementModal, handleSaveSettlement,
  handleBulkAcceptSuggestions, handleDeleteDebt, handleDeleteSettlement
} = usePeopleDebtActions({
  runDebtSave, runSettlementSave, showDebtModal, showSettlementModal,
  preselectedTx, preselectedDebtId, selectedPersonDetail, errorMessage,
  runBusy, loadPeople, showTemporaryFeedback
});

// Lifecycle
onMounted(async () => {
  await Promise.all([loadReferenceData(), loadPeople(false)]);
});
onUnmounted(() => clearTimeout(feedbackTimer));
</script>

<template>
  <div class="space-y-6">
    <PageHeader :parent-label="t('Avançado')" parent-to="/mais" :title="t('Pessoas & Entidades')"
      :description="t('Saldos, acertos de dívidas e movimentos associados diretamente')">
      <template #actions>
      <div class="flex max-w-full flex-wrap items-center gap-2">
        <UiActionsMenu>
        <UiButton
         
          class="gap-1.5 border border-accent-line bg-accent-soft text-accent"
          @click="showDiscoverModal = true"
        >
          <Sparkles class="w-4 h-4" />
{{ t('Detetar nos Movimentos') }} </UiButton>

        <UiButton class="gap-1.5" @click="showCleanupModal = true">{{ t('Limpar perfis') }}</UiButton>
        <UiButton class="gap-1.5" @click="showCompanyLookup = true">{{ t('Descobrir empresa online') }}</UiButton>
        <RouterLink to="/organizar?tab=CLEANUP#unificar-perfis"
          class="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-sm font-medium text-ink hover:bg-surface-2">
          {{ t('Unificar perfis') }}
        </RouterLink>
        </UiActionsMenu>
        <UiButton variant="primary"
         
          class="gap-1.5"
          @click="openCreatePerson"
        >
          <UserPlus class="w-4 h-4" />
{{ t('Novo Perfil') }} </UiButton>
      </div>
      </template>
    </PageHeader>

    <UiAlert variant="success" v-if="feedbackMessage" class="p-3 text-sm">
      {{ feedbackMessage }}
    </UiAlert>

    <UiAlert variant="error" v-if="errorMessage" class="p-3 text-sm">
      {{ errorMessage }}
    </UiAlert>

    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <!-- Lista Lateral de Perfis -->
      <UiCard as="div" :padded="false" class="lg:col-span-4 overflow-hidden">
        <div class="px-4 py-3 border-b border-line space-y-2">
          <div class="text-xs font-semibold uppercase text-muted">
{{ t('Perfis (') }}{{ filteredPeople.length }})
          </div>
          <UiSegmentedControl v-model="typeFilter" class="grid w-full grid-cols-3"
            :options="[{ value: 'ALL', label: t('Todos') }, { value: 'PERSON', label: t('Pessoas') }, { value: 'ENTITY', label: t('Entidades') }]"
            :aria-label="t('Perfis (') + filteredPeople.length + ')'" />
        </div>

        <div class="border-b border-line px-4 py-3">
          <ListControls
            v-model:query="peopleQuery" v-model:sort-value="peopleSort" v-model:page="peoplePage"
            :sort-dir="peopleSortDir" :sort-options="peopleSortOptions" :total="peopleTotal" :total-pages="peoplePages"
            :search-label="t('Pesquisar perfis')" @toggle-sort-dir="togglePeopleSortDir"
          />
          <p class="mt-2 text-xs text-muted">{{ t('Valor à direita: saldo de dívidas desde sempre (entidades sem dívidas: fluxo recebido − gasto, desde sempre).') }}</p>
        </div>
        <UiLoadingState v-if="loadingList && people.length === 0" :label="t('A carregar...')" />
        <UiEmptyState v-else-if="filteredPeople.length === 0" class="m-4"
          :title="t(emptyFilterTitle)" />

        <div v-else class="divide-y divide-line max-h-[65vh] overflow-y-auto">
          <UiButton variant="ghost"
            v-for="p in visiblePeople"
            :key="p.id"
           
            class="w-full px-4 py-3 text-left flex items-center justify-between gap-2 transition-colors"
            :class="selectedPersonId === p.id ? 'bg-positive-soft hover:bg-positive-soft ring-1 ring-inset ring-primary' : 'hover:bg-surface-2'" :aria-current="selectedPersonId === p.id ? 'true' : undefined"
            @click="loadPersonDetail(p.id)"
          >
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <p class="text-sm font-semibold text-ink truncate">{{ maskSensitiveText(p.name) }}</p>
                <UiBadge variant="neutral" :class="p.type === 'ENTITY' ? 'bg-warning-soft text-warning-ink' : 'bg-info-soft text-info-ink'" class="px-1.5 font-semibold shrink-0">
                  {{ p.type === 'ENTITY' ? t('Entidade') : t('Pessoa') }}
                </UiBadge>
              </div>
              <p class="text-xs text-muted truncate mt-0.5">
                {{ profileSecondaryLine(p) }}
              </p>
            </div>
            <span
              :title="sidebarValueLabel(p)"
              :aria-label="t('{0}: {1}', [sidebarValueLabel(p), formatCents(getSidebarSummaryValue(p))])"
              class="privacy-sensitive tabular-nums text-xs font-bold whitespace-nowrap"
              :class="getSidebarSummaryValue(p) > 0 ? 'text-positive' : getSidebarSummaryValue(p) < 0 ? 'text-negative' : 'text-muted'"
            >
              {{ getSidebarSummaryValue(p) === 0 && !privacyMasked ? '—' : formatCents(getSidebarSummaryValue(p)) }}
            </span>
          </UiButton>
        </div>
      </UiCard>

      <!-- Painel Detalhado -->
      <div class="lg:col-span-8">
        <PersonDetailPanel
          v-if="selectedPersonDetail"
          :person="selectedPersonDetail"
          :suggestions-busy="isBusy('bulk-settlements')"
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
        <UiEmptyState v-else :title="t('Seleciona um perfil à esquerda para ver o detalhe, movimentos associados e histórico.')" />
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
    <ProfileCleanupModal :open="showCleanupModal" @close="showCleanupModal = false" @cleaned="loadPeople(true)" />
    <CompanyLookupModal :open="showCompanyLookup" :categories="categories" @close="showCompanyLookup = false" @success="showTemporaryFeedback" @error="errorMessage = $event" />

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