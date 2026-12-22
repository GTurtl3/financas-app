<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { useModalFocus } from '../../composables/useModalFocus.js';
import { computed, ref, watch } from 'vue';
import { Link2, Search } from 'lucide-vue-next';
import { personService } from '../../services/personService.js';
import { formatCents, formatDatePt, getTransactionTypeMeta } from '../../utils/formatters.js';
import SortableTh from '../SortableTh.vue';
import { useSortable } from '../../composables/useSortable.js';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  person: { type: Object, default: null }
});
const emit = defineEmits(['close', 'linked']);
const { dialogRef, titleId } = useModalFocus(() => props.open && Boolean(props.person), () => { if (!saving.value) emit('close'); });

// Variables
const searchTerm = ref('');
const candidates = ref([]);
const selectedIds = ref([]);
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

async function fetchCandidates(append = false) {
  if (!props.person) return;
  loading.value = true;
  errorMessage.value = '';
  if (!append) selectedIds.value = [];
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
  <div v-if="open && person" class="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 p-4" ref="dialogRef" tabindex="-1" role="dialog" aria-modal="true" :aria-labelledby="titleId">
    <div class="w-full max-w-4xl rounded-2xl bg-surface p-6 shadow-xl space-y-4 max-h-[90dvh] flex flex-col">
      <div class="flex items-center justify-between gap-4">
        <div>
          <h2 class="text-lg font-bold text-ink" :id="titleId">{{ t('Associar Movimentos a') }} {{ person.name }}</h2>
          <p class="text-xs text-muted mt-0.5">
{{ t('Associa pagamentos, salários ou movimentos normais diretamente a este perfil (sem criar dívidas).') }} </p>
        </div>
        <button type="button" class="btn-icon -mr-2 -mt-2 text-lg leading-none" :aria-label="t('Fechar')" :disabled="saving" @click="emit('close')">✕</button>
      </div>

      <div class="flex gap-2">
        <input :aria-label="t('Pesquisar por descrição (ou deixa vazio para ver todos os não associados)')"
          v-model="searchTerm"
          type="text"
          :placeholder="t('Pesquisar por descrição (ou deixa vazio para ver todos os não associados)...')"
          class="flex-1 rounded-lg border border-line-strong px-3 py-2 text-sm focus:border-primary"
          @keyup.enter="fetchCandidates()"
        />
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg bg-inkbtn px-4 py-2 text-xs font-medium text-inkbtn-ink hover:bg-inkbtn-hover"
          @click="fetchCandidates"
        >
          <Search class="w-3.5 h-3.5" />
{{ t('Procurar') }} </button>
      </div>

      <div v-if="errorMessage" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-xs text-negative" role="alert">
        {{ errorMessage }}
      </div>

      <div v-if="candidates.length > 0" class="flex items-center justify-between text-xs text-ink-2">
        <span>{{ candidates.length }} {{ t('movimento(s) disponível(is) · Selecionados:') }} <strong>{{ selectedIds.length }}</strong></span>
        <button type="button" class="font-medium text-accent hover:underline" @click="toggleSelectAll">
          {{ allSelected ? t('Limpar Seleção') : t('Selecionar Todos') }}
        </button>
      </div>

      <div class="flex-1 overflow-y-auto border border-line rounded-xl">
        <div v-if="loading" class="p-8 text-sm text-muted text-center">{{ t('A procurar movimentos...') }}</div>
        <div v-else-if="candidates.length === 0" class="p-8 text-sm text-muted text-center">
{{ t('Nenhum movimento livre encontrado para esta pesquisa. Experimenta limpar a pesquisa.') }} </div>

        <table v-else class="w-full text-left text-sm">
          <thead class="bg-surface-2 border-b border-line text-xs uppercase text-muted sticky top-0">
            <tr>
              <th class="px-3 py-2.5 w-10">
                <label class="flex min-h-11 min-w-11 items-center justify-center"><input type="checkbox" :checked="allSelected" :indeterminate.prop="selectedIds.length > 0 && !allSelected" :aria-label="t('Selecionar todos os movimentos')" class="h-5 w-5 rounded border-line-strong" @change="toggleSelectAll" /></label>
              </th>
              <SortableTh class="px-3 py-2.5" column="date" :label="t('Data')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-3 py-2.5" column="description" :label="t('Descrição')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-3 py-2.5" column="account_name" :label="t('Conta')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-3 py-2.5" column="type" :label="t('Tipo')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-3 py-2.5" column="amount" align="right" :label="t('Valor')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr
              v-for="tx in sortedCandidates"
              :key="tx.id"
              class="hover:bg-surface-2 cursor-pointer"
              @click="toggleRow(tx.id)"
            >
              <td class="px-3 py-2.5" @click.stop>
                <label class="flex min-h-11 min-w-11 items-center justify-center">
                  <input
                    type="checkbox"
                    :checked="selectedIds.includes(tx.id)"
                    :aria-label="t('Selecionar movimento {0}', [tx.description])"
                    class="h-5 w-5 rounded border-line-strong text-positive"
                    @change="toggleRow(tx.id)"
                  />
                </label>
              </td>
              <td class="px-3 py-2.5 whitespace-nowrap text-xs text-ink-2">{{ formatDatePt(tx.date) }}</td>
              <td class="px-3 py-2.5 text-xs font-medium text-ink max-w-xs truncate" :title="tx.description">
                {{ tx.description }}
              </td>
              <td class="px-3 py-2.5 text-xs text-muted">{{ tx.account_name }}</td>
              <td class="px-3 py-2.5">
                <span class="px-2 py-0.5 rounded-full text-xs font-medium border" :class="getTransactionTypeMeta(tx.type).badgeClass">
                  {{ getTransactionTypeMeta(tx.type).label }}
                </span>
              </td>
              <td class="px-3 py-2.5 text-right text-xs font-bold whitespace-nowrap" :class="tx.amount >= 0 ? 'text-positive' : 'text-ink'">
                {{ formatCents(tx.amount) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <button v-if="hasMore" type="button" class="btn-secondary self-center" :disabled="loading" @click="fetchCandidates(true)">{{ t('Carregar mais movimentos') }}</button>
      <div class="flex justify-end gap-2">
        <button type="button" class="rounded-lg border border-line-strong px-4 py-2 text-sm text-ink-2" :disabled="saving" @click="emit('close')">
{{ t('Cancelar') }} </button>
        <button
          type="button"
          :disabled="saving || selectedIds.length === 0"
          class="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover"
          @click="handleLinkSelected"
        >
          <Link2 class="w-4 h-4" />
          {{ saving ? t('A associar...') : t('Associar Selecionados ({0})', [selectedIds.length]) }}
        </button>
      </div>
    </div>
  </div>
</template>