<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { computed, ref, watch } from 'vue';
import { Sparkles, UserCheck } from 'lucide-vue-next';
import { personService } from '../../services/personService.js';
import { formatCents } from '../../utils/formatters.js';
import SortableTh from '../SortableTh.vue';
import { useSortable } from '../../composables/useSortable.js';
import UiButton from '../ui/UiButton.vue';
import UiModal from '../ui/UiModal.vue';
import UiCheckbox from '../ui/UiCheckbox.vue';
import UiDataTable from '../ui/UiDataTable.vue';
import UiInput from '../ui/UiInput.vue';
import UiSelect from '../ui/UiSelect.vue';
import UiAlert from '../ui/UiAlert.vue';
import UiLoadingState from '../ui/UiLoadingState.vue';
import UiEmptyState from '../ui/UiEmptyState.vue';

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
const tableColumns = [
  { key: 'select', label: '', cellClass: 'px-3 py-2.5' },
  { key: 'name', label: '', cellClass: 'px-3 py-2.5' },
  { key: 'type', label: '', cellClass: 'px-3 py-2.5' },
  { key: 'count', label: '', align: 'center', cellClass: 'px-3 py-2.5 text-xs font-semibold text-ink-2' },
  { key: 'totalAmount', label: '', align: 'right', cellClass: 'px-3 py-2.5 text-xs font-semibold whitespace-nowrap' },
  { key: 'sampleDescription', label: '', cellClass: 'px-3 py-2.5 text-xs text-muted' }
];
const candidateKey = (cand) => candidates.value.indexOf(cand);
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
  <UiModal :open="open" :busy="saving" size="2xl" panel-class="flex flex-col"
    :title="t('Detetar Pessoas & Entidades nos Movimentos')" @close="emit('close')">
    <template #header="{ titleId }">
      <div class="flex items-center gap-2.5">
        <div class="w-9 h-9 rounded-lg bg-accent-soft text-accent flex items-center justify-center">
          <Sparkles class="w-5 h-5" />
        </div>
        <div>
          <h2 class="text-lg font-bold text-ink" :id="titleId">{{ t('Detetar Pessoas & Entidades nos Movimentos') }}</h2>
          <p class="text-xs text-muted">{{ t('Perfis extraídos automaticamente dos extratos (nomes já existentes são ignorados).') }}</p>
        </div>
      </div>
    </template>
    <div class="flex min-h-0 flex-1 flex-col space-y-4">

      <UiAlert variant="error" v-if="errorMessage" class="p-3 text-xs">
        {{ errorMessage }}
      </UiAlert>

      <div v-if="!loading && candidates.length > 0" class="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span class="text-ink-2">
{{ t('Encontrados') }} <strong>{{ candidates.length }}</strong> {{ t('candidatos · Selecionados:') }} <strong>{{ selectedItems.length }}</strong>
        </span>
        <UiInput v-model="searchTerm" type="search" :placeholder="t('Pesquisar candidatos...')" :aria-label="t('Pesquisar candidatos...')" />
        <div class="flex gap-2">
          <UiButton class="rounded-md border border-line-strong px-2.5 py-1 text-ink-2 hover:bg-surface-2" @click="selectOnlyPeople">
{{ t('Só Pessoas') }} </UiButton>
          <UiButton class="rounded-md border border-line-strong px-2.5 py-1 text-ink-2 hover:bg-surface-2" @click="selectAll">
{{ t('Selecionar Todos') }} </UiButton>
          <UiButton class="rounded-md border border-line-strong px-2.5 py-1 text-ink-2 hover:bg-surface-2" @click="selectFiltered">
{{ t('Selecionar Filtrados') }} </UiButton>
          <UiButton class="rounded-md border border-line-strong px-2.5 py-1 text-ink-2 hover:bg-surface-2" @click="clearAll">
{{ t('Limpar') }} </UiButton>
        </div>
      </div>

      <div class="flex-1 overflow-y-auto border border-line rounded-xl">
        <UiLoadingState v-if="loading" :label="t('A analisar descrições dos movimentos...')" />

        <UiEmptyState v-else-if="candidates.length === 0" class="m-4 border-0"
          :title="t('Nenhum novo perfil detetado (todos os candidatos já existem ou não há repetições suficientes).')" />

        <UiDataTable v-else plain :columns="tableColumns" :rows="pagedCandidates"
          :row-key="candidateKey" :row-class="() => 'hover:bg-surface-2'"
          head-class="bg-surface-2 border-b border-line text-xs uppercase text-muted sticky top-0"
          :caption="t('Detetar Pessoas & Entidades nos Movimentos')">
          <template #head-select><th class="px-3 py-2.5 w-10"></th></template>
          <template #head-name><SortableTh class="px-3 py-2.5" column="name" :label="t('Nome do Perfil')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></template>
          <template #head-type><SortableTh class="px-3 py-2.5" column="type" :label="t('Tipo')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></template>
          <template #head-count><SortableTh class="px-3 py-2.5" column="count" align="center" :label="t('Mov.')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></template>
          <template #head-totalAmount><SortableTh class="px-3 py-2.5" column="totalAmount" align="right" :label="t('Total')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></template>
          <template #head-sampleDescription><SortableTh class="px-3 py-2.5" column="sampleDescription" :label="t('Exemplo no Extrato')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></template>
          <template #cell-select="{ row: cand }">
            <UiCheckbox v-model="cand.selected" :aria-label="t('Selecionar candidato {0}', [cand.name])" class="flex min-w-11 items-center justify-center" />
          </template>
          <template #cell-name="{ row: cand }">
            <UiInput v-model="cand.name" type="text" :aria-label="t('Nome do candidato')" class="w-full min-w-[170px]" input-class="text-xs" />
          </template>
          <template #cell-type="{ row: cand }">
            <UiSelect v-model="cand.type" :aria-label="t('Tipo de {0}', [cand.name])" input-class="text-xs">
              <option value="PERSON">{{ t('Pessoa') }}</option>
              <option value="ENTITY">{{ t('Entidade') }}</option>
            </UiSelect>
          </template>
          <template #cell-count="{ row: cand }">{{ cand.count }}</template>
          <template #cell-totalAmount="{ row: cand }">
            <span :class="cand.totalAmount >= 0 ? 'text-positive' : 'text-ink'">{{ formatCents(cand.totalAmount) }}</span>
          </template>
          <template #cell-sampleDescription="{ row: cand }">
            <span class="block max-w-[220px] truncate" :title="cand.sampleDescription">{{ cand.sampleDescription }}</span>
          </template>
        </UiDataTable>
      </div>

      <UiAlert variant="success" v-if="lastBatch" class="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
        <span>{{ t('{0} perfil(is) criado(s). Podes desfazer o lote.', [lastBatch.createdCount]) }}</span>
        <UiButton class="" :disabled="saving" @click="undoLastBatch">{{ t('Desfazer lote') }}</UiButton>
      </UiAlert>
      <div v-if="pageCount > 1" class="flex items-center justify-between text-xs text-ink-2">
        <UiButton class="" :disabled="page <= 1" @click="page -= 1">{{ t('Anterior') }}</UiButton>
        <span>{{ t('Página {0} de {1} · a mostrar {2} de {3}', [page, pageCount, pagedCandidates.length, filteredCandidates.length]) }}</span>
        <UiButton class="" :disabled="page >= pageCount" @click="page += 1">{{ t('Seguinte') }}</UiButton>
      </div>
      <div class="flex justify-end gap-2">
        <UiButton class="rounded-lg border border-line-strong px-4 py-2 text-sm text-ink-2" :disabled="saving" @click="finish">
{{ t('Fechar') }} </UiButton>
        <UiButton variant="primary"
         
          :disabled="saving || selectedItems.length === 0" :loading="saving"
          class="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover"
          @click="handleCreateSelected"
        >
          <UserCheck class="w-4 h-4" />
          {{ saving ? t('A criar...') : t('Criar Perfis Selecionados ({0})', [selectedItems.length]) }}
        </UiButton>
      </div>
    </div>
  </UiModal>
</template>
