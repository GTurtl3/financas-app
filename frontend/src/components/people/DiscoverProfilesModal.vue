<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { useModalFocus } from '../../composables/useModalFocus.js';
import { computed, ref, watch } from 'vue';
import { Sparkles, UserCheck } from 'lucide-vue-next';
import { personService } from '../../services/personService.js';
import { formatCents } from '../../utils/formatters.js';
import SortableTh from '../SortableTh.vue';
import { useSortable } from '../../composables/useSortable.js';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false }
});
const emit = defineEmits(['close', 'created']);
const { dialogRef, titleId } = useModalFocus(() => props.open, () => { if (!saving.value) emit('close'); });

// Variables
const loading = ref(false);
const saving = ref(false);
const errorMessage = ref('');
const candidates = ref([]);
const searchTerm = ref('');
const page = ref(1);
const pageSize = 100;
const lastBatch = ref(null);
const filteredCandidates = computed(() => {
  const term = searchTerm.value.trim().toLowerCase();
  if (!term) return candidates.value;
  return candidates.value.filter((c) => `${c.name} ${c.sampleDescription}`.toLowerCase().includes(term));
});
const pageCount = computed(() => Math.max(1, Math.ceil(filteredCandidates.value.length / pageSize)));
const { sortKey, sortDir, toggleSort, sortedRows: sortedCandidates } = useSortable({
  key: 'discover-profiles',
  rows: filteredCandidates,
  columns: {
    name: {}, type: {}, count: { defaultDir: 'desc' },
    totalAmount: { defaultDir: 'desc' }, sampleDescription: {}
  },
  defaultSort: { key: 'count', dir: 'desc' }
});

const pagedCandidates = computed(() =>
  sortedCandidates.value.slice((page.value - 1) * pageSize, page.value * pageSize)
);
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
function selectFiltered() {
  filteredCandidates.value.forEach((c) => { c.selected = true; });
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
    page.value = 1;
    lastBatch.value = null;
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    loading.value = false;
  }
}

// Main Logic
async function handleCreateSelected() {
  if (saving.value || selectedItems.value.length === 0) return;
  saving.value = true;
  errorMessage.value = '';

  try {
    const res = await personService.bulkCreate(selectedItems.value);
    lastBatch.value = res;
    candidates.value = candidates.value.filter((c) => !c.selected);
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    saving.value = false;
  }
}

async function undoLastBatch() {
  if (saving.value || !lastBatch.value?.batch_id) return;
  saving.value = true;
  try {
    await personService.bulkUndo(lastBatch.value.batch_id);
    lastBatch.value = null;
    await loadCandidates();
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    saving.value = false;
  }
}
function finish() {
  if (saving.value) return;
  if (lastBatch.value) emit('created', lastBatch.value.createdCount);
  else emit('close');
}

// Lifecycle
watch(searchTerm, () => { page.value = 1; });
watch(pageCount, (count) => { if (page.value > count) page.value = count; });
watch(() => props.open, (isOpen) => {
  if (isOpen) loadCandidates();
});
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 p-4" ref="dialogRef" tabindex="-1" role="dialog" aria-modal="true" :aria-labelledby="titleId">
    <div class="w-full max-w-4xl rounded-2xl bg-surface p-6 shadow-xl space-y-4 max-h-[90dvh] flex flex-col">
      <div class="flex items-center justify-between gap-4">
        <div class="flex items-center gap-2.5">
          <div class="w-9 h-9 rounded-lg bg-accent-soft text-accent flex items-center justify-center">
            <Sparkles class="w-5 h-5" />
          </div>
          <div>
            <h2 class="text-lg font-bold text-ink" :id="titleId">{{ t('Detetar Pessoas & Entidades nos Movimentos') }}</h2>
            <p class="text-xs text-muted">
{{ t('Perfis extraídos automaticamente dos extratos (nomes já existentes são ignorados).') }} </p>
          </div>
        </div>
        <button type="button" class="btn-icon -mr-2 -mt-2 text-lg leading-none" :aria-label="t('Fechar')" :disabled="saving" @click="emit('close')">✕</button>
      </div>

      <div v-if="errorMessage" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-xs text-negative" role="alert">
        {{ errorMessage }}
      </div>

      <div v-if="!loading && candidates.length > 0" class="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span class="text-ink-2">
{{ t('Encontrados') }} <strong>{{ candidates.length }}</strong> {{ t('candidatos · Selecionados:') }} <strong>{{ selectedItems.length }}</strong>
        </span>
        <input v-model="searchTerm" type="search" :placeholder="t('Pesquisar candidatos...')" :aria-label="t('Pesquisar candidatos...')" class="rounded-md border border-line-strong px-2.5 py-1 text-ink" />
        <div class="flex gap-2">
          <button type="button" class="rounded-md border border-line-strong px-2.5 py-1 text-ink-2 hover:bg-surface-2" @click="selectOnlyPeople">
{{ t('Só Pessoas') }} </button>
          <button type="button" class="rounded-md border border-line-strong px-2.5 py-1 text-ink-2 hover:bg-surface-2" @click="selectAll">
{{ t('Selecionar Todos') }} </button>
          <button type="button" class="rounded-md border border-line-strong px-2.5 py-1 text-ink-2 hover:bg-surface-2" @click="selectFiltered">
{{ t('Selecionar Filtrados') }} </button>
          <button type="button" class="rounded-md border border-line-strong px-2.5 py-1 text-ink-2 hover:bg-surface-2" @click="clearAll">
{{ t('Limpar') }} </button>
        </div>
      </div>

      <div class="flex-1 overflow-y-auto border border-line rounded-xl">
        <div v-if="loading" class="p-8 text-sm text-muted text-center">
{{ t('A analisar descrições dos movimentos...') }} </div>

        <div v-else-if="candidates.length === 0" class="p-8 text-sm text-muted text-center">
{{ t('Nenhum novo perfil detetado (todos os candidatos já existem ou não há repetições suficientes).') }} </div>

        <table v-else class="w-full text-left text-sm">
          <thead class="bg-surface-2 border-b border-line text-xs uppercase text-muted sticky top-0">
            <tr>
              <th class="px-3 py-2.5 w-10"></th>
              <SortableTh class="px-3 py-2.5" column="name" :label="t('Nome do Perfil')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-3 py-2.5" column="type" :label="t('Tipo')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-3 py-2.5" column="count" align="center" :label="t('Mov.')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-3 py-2.5" column="totalAmount" align="right" :label="t('Total')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-3 py-2.5" column="sampleDescription" :label="t('Exemplo no Extrato')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr v-for="(cand, idx) in pagedCandidates" :key="idx" class="hover:bg-surface-2">
              <td class="px-3 py-2.5">
                <label class="flex min-h-11 min-w-11 items-center justify-center"><input v-model="cand.selected" type="checkbox" class="h-5 w-5 rounded border-line-strong text-positive" :aria-label="t('Selecionar candidato {0}', [cand.name])" /></label>
              </td>
              <td class="px-3 py-2.5">
                <input
                  v-model="cand.name"
                  type="text"
                  class="min-h-11 w-full min-w-[170px] rounded-md border border-line-strong px-2.5 py-1 text-xs font-medium" :aria-label="t('Nome do candidato')"
                />
              </td>
              <td class="px-3 py-2.5">
                <select v-model="cand.type" class="min-h-11 rounded-md border border-line-strong bg-surface px-2 py-1 text-xs" :aria-label="t('Tipo de {0}', [cand.name])">
                  <option value="PERSON">{{ t('Pessoa') }}</option>
                  <option value="ENTITY">{{ t('Entidade') }}</option>
                </select>
              </td>
              <td class="px-3 py-2.5 text-center text-xs font-semibold text-ink-2">
                {{ cand.count }}
              </td>
              <td class="px-3 py-2.5 text-right text-xs font-semibold whitespace-nowrap" :class="cand.totalAmount >= 0 ? 'text-positive' : 'text-ink'">
                {{ formatCents(cand.totalAmount) }}
              </td>
              <td class="px-3 py-2.5 text-xs text-muted max-w-[220px] truncate" :title="cand.sampleDescription">
                {{ cand.sampleDescription }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="lastBatch" class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-positive-soft border border-positive-line p-3 text-xs text-positive" role="status">
        <span>{{ t('{0} perfil(is) criado(s). Podes desfazer o lote.', [lastBatch.createdCount]) }}</span>
        <button type="button" class="btn-secondary" :disabled="saving" @click="undoLastBatch">{{ t('Desfazer lote') }}</button>
      </div>
      <div v-if="pageCount > 1" class="flex items-center justify-between text-xs text-ink-2">
        <button type="button" class="btn-secondary" :disabled="page <= 1" @click="page -= 1">{{ t('Anterior') }}</button>
        <span>{{ t('Página {0} de {1} · a mostrar {2} de {3}', [page, pageCount, pagedCandidates.length, filteredCandidates.length]) }}</span>
        <button type="button" class="btn-secondary" :disabled="page >= pageCount" @click="page += 1">{{ t('Seguinte') }}</button>
      </div>
      <div class="flex justify-end gap-2">
        <button type="button" class="rounded-lg border border-line-strong px-4 py-2 text-sm text-ink-2" :disabled="saving" @click="finish">
{{ t('Fechar') }} </button>
        <button
          type="button"
          :disabled="saving || selectedItems.length === 0"
          class="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover"
          @click="handleCreateSelected"
        >
          <UserCheck class="w-4 h-4" />
          {{ saving ? t('A criar...') : t('Criar Perfis Selecionados ({0})', [selectedItems.length]) }}
        </button>
      </div>
    </div>
  </div>
</template>