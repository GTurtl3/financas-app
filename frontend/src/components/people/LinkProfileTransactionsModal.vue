<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { computed, ref, watch } from 'vue';
import { Link2, Search } from 'lucide-vue-next';
import { personService } from '../../services/personService.js';
import { formatCents, formatDatePt, getTransactionTypeMeta, maskSensitiveText } from '../../utils/formatters.js';
import SortableTh from '../SortableTh.vue';
import { useSortable } from '../../composables/useSortable.js';
import UiButton from '../ui/UiButton.vue';
import UiModal from '../ui/UiModal.vue';
import UiCheckbox from '../ui/UiCheckbox.vue';
import UiDataTable from '../ui/UiDataTable.vue';
import UiInput from '../ui/UiInput.vue';
import UiAlert from '../ui/UiAlert.vue';
import UiBadge from '../ui/UiBadge.vue';
import UiLoadingState from '../ui/UiLoadingState.vue';
import UiEmptyState from '../ui/UiEmptyState.vue';
import { useBatchSelection } from '../../composables/useBatchSelection.js';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  person: { type: Object, default: null }
});
const emit = defineEmits(['close', 'linked']);

// Variables
const searchTerm = ref('');
const candidates = ref([]);
const loading = ref(false);
const saving = ref(false);
const errorMessage = ref('');
const hasMore = ref(false);
const { sortKey, sortDir, toggleSort, sortedRows: sortedCandidates } = useSortable({
  key: 'link-profile-transactions',
  rows: candidates,
  columns: {
    date: { defaultDir: 'desc' }, description: {}, account_name: {}, type: {},
    amount: { defaultDir: 'desc' }
  },
  defaultSort: { key: 'date', dir: 'desc' }
});

const tableColumns = [
  { key: 'select', label: '', cellClass: 'px-3 py-2.5' },
  { key: 'date', label: '', cellClass: 'px-3 py-2.5 whitespace-nowrap text-xs text-ink-2' },
  { key: 'description', label: '', cellClass: 'px-3 py-2.5 text-xs font-medium text-ink' },
  { key: 'account_name', label: '', cellClass: 'px-3 py-2.5 text-xs text-muted' },
  { key: 'type', label: '', cellClass: 'px-3 py-2.5' },
  { key: 'amount', label: '', align: 'right', cellClass: 'px-3 py-2.5 text-xs font-bold whitespace-nowrap' }
];
// Seleção em lote uniforme (design system).
const { selected, selectedItems, selectedCount, toggle, selectAll, selectNone, clear, isSelected } =
  useBatchSelection(candidates);
const selectedIds = computed(() => selectedItems.value.map((tx) => tx.id));
const allSelected = computed(() =>
  candidates.value.length > 0 && selectedCount.value === candidates.value.length
);
function toggleSelectAll() {
  if (allSelected.value) selectNone(); else selectAll();
}
function toggleRow(tx) {
  toggle(tx, !isSelected(tx));
}

async function fetchCandidates(append = false) {
  if (!props.person) return;
  loading.value = true;
  errorMessage.value = '';
  if (!append) clear();
  try {
    const res = await personService.getLinkableTransactions(
      props.person.id,
      searchTerm.value.trim(),
      { limit: 100, offset: append ? candidates.value.length : 0 }
    );
    const items = Array.isArray(res) ? res : res.items;
    candidates.value = append ? [...candidates.value, ...items] : items;
    hasMore.value = Boolean(res.has_more);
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
  if (saving.value || !props.person || selectedIds.value.length === 0) return;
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
  <UiModal :open="open && Boolean(person)" :busy="saving" size="2xl" panel-class="flex flex-col" :title="t('Associar Movimentos a') + ' ' + (person?.name || '')" :description="t('Associa pagamentos, salários ou movimentos normais diretamente a este perfil (sem criar dívidas).')" @close="emit('close')">
    <div class="flex min-h-0 flex-1 flex-col space-y-4">

      <div class="flex gap-2">
        <UiInput :aria-label="t('Pesquisar por descrição (ou deixa vazio para ver todos os não associados)')"
          v-model="searchTerm"
          type="text"
          :placeholder="t('Pesquisar por descrição (ou deixa vazio para ver todos os não associados)...')"
         
          @keyup.enter="fetchCandidates()" class="flex-1" />
        <UiButton variant="dark"
         
          class="inline-flex items-center gap-1.5 rounded-lg bg-inkbtn px-4 py-2 text-xs font-medium text-inkbtn-ink hover:bg-inkbtn-hover"
          @click="fetchCandidates"
        >
          <Search class="w-3.5 h-3.5" />
{{ t('Procurar') }} </UiButton>
      </div>

      <UiAlert variant="error" v-if="errorMessage" class="p-3 text-xs">
        {{ errorMessage }}
      </UiAlert>

      <div v-if="candidates.length > 0" class="flex items-center justify-between text-xs text-ink-2">
        <span>{{ candidates.length }} {{ t('movimento(s) disponível(is) · Selecionados:') }} <strong>{{ selectedIds.length }}</strong></span>
        <UiButton variant="ghost" class="px-0 py-0 font-medium text-accent hover:underline" @click="toggleSelectAll">
          {{ allSelected ? t('Limpar Seleção') : t('Selecionar Todos') }}
        </UiButton>
      </div>

      <div class="flex-1 overflow-y-auto border border-line rounded-xl">
        <UiLoadingState v-if="loading" :label="t('A procurar movimentos...')" />
        <UiEmptyState v-else-if="candidates.length === 0" class="m-4 border-0"
          :title="t('Nenhum movimento livre encontrado para esta pesquisa. Experimenta limpar a pesquisa.')" />

        <UiDataTable v-else plain :columns="tableColumns" :rows="sortedCandidates"
          :row-class="() => 'hover:bg-surface-2 cursor-pointer'"
          head-class="bg-surface-2 border-b border-line text-xs uppercase text-muted sticky top-0"
          :caption="t('Associar Movimentos a') + ' ' + person.name"
          @row-click="toggleRow">
          <template #head-select>
            <th class="px-3 py-2.5 w-10">
              <UiCheckbox :model-value="allSelected" :indeterminate="selectedIds.length > 0 && !allSelected" :aria-label="t('Selecionar todos os movimentos')" class="flex min-w-11 items-center justify-center" @change="toggleSelectAll" />
            </th>
          </template>
          <template #head-date><SortableTh class="px-3 py-2.5" column="date" :label="t('Data')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></template>
          <template #head-description><SortableTh class="px-3 py-2.5" column="description" :label="t('Descrição')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></template>
          <template #head-account_name><SortableTh class="px-3 py-2.5" column="account_name" :label="t('Conta')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></template>
          <template #head-type><SortableTh class="px-3 py-2.5" column="type" :label="t('Tipo')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></template>
          <template #head-amount><SortableTh class="px-3 py-2.5" column="amount" align="right" :label="t('Valor')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></template>
          <template #cell-select="{ row: tx }">
            <span @click.stop>
              <UiCheckbox :model-value="selected.has(tx.id)" :aria-label="t('Selecionar movimento {0}', [maskSensitiveText(tx.description)])" class="flex min-w-11 items-center justify-center" @change="(checked) => toggle(tx, checked)" />
            </span>
          </template>
          <template #cell-date="{ row: tx }">{{ formatDatePt(tx.date) }}</template>
          <template #cell-description="{ row: tx }">
            <span class="block max-w-xs truncate" :title="maskSensitiveText(tx.description)">{{ maskSensitiveText(tx.description) }}</span>
          </template>
          <template #cell-account_name="{ row: tx }">{{ maskSensitiveText(tx.account_name) }}</template>
          <template #cell-type="{ row: tx }">
            <UiBadge variant="neutral" :class="getTransactionTypeMeta(tx.type).badgeClass">{{ getTransactionTypeMeta(tx.type).label }}</UiBadge>
          </template>
          <template #cell-amount="{ row: tx }">
            <span :class="tx.amount >= 0 ? 'text-positive' : 'text-ink'">{{ formatCents(tx.amount) }}</span>
          </template>
        </UiDataTable>
      </div>

      <UiButton v-if="hasMore" class=" self-center" :disabled="loading" @click="fetchCandidates(true)">{{ t('Carregar mais movimentos') }}</UiButton>
      <div class="flex justify-end gap-2">
        <UiButton class="rounded-lg border border-line-strong px-4 py-2 text-sm text-ink-2" :disabled="saving" @click="emit('close')">
{{ t('Cancelar') }} </UiButton>
        <UiButton variant="primary"
         
          :disabled="saving || selectedIds.length === 0" :loading="saving"
          class="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover"
          @click="handleLinkSelected"
        >
          <Link2 class="w-4 h-4" />
          {{ saving ? t('A associar...') : t('Associar Selecionados ({0})', [selectedIds.length]) }}
        </UiButton>
      </div>
    </div>
  </UiModal>
</template>
