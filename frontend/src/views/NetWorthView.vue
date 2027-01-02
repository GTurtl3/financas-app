<script setup>
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { computed, onMounted, reactive, ref } from 'vue';
import { netWorthService } from '../services/netWorthService.js';
import { formatCents, formatDatePt, parseEurosToCents, centsToEuroInput } from '../utils/formatters.js';
import { localTodayISO } from '../utils/localDate.js';
import { useActionBusy } from '../composables/useActionBusy.js';
import { useListControls } from '../composables/useListControls.js';
import { confirmDanger } from '../services/confirmDialog.js';

const summary = ref(null);
const snapshots = ref([]);
const errorMessage = ref('');
const form = reactive({ name: '', kind: 'ASSET', category: 'OTHER', valueEuros: '0,00' });
const { isBusy, run: runBusy } = useActionBusy();
const itemSortOptions = [
  { value: 'name', label: 'Nome', get: (i) => i.name },
  { value: 'value', label: 'Valor', get: (i) => i.value_cents },
  { value: 'kind', label: 'Tipo', get: (i) => i.kind }
];
const { query: itemQuery, sortValue: itemSort, sortDir: itemSortDir, page: itemPage, visibleRows: visibleItems, totalFiltered: itemTotal, totalPages: itemPages, toggleSortDir: toggleItemSortDir } =
  useListControls(() => summary.value?.items ?? [], { searchText: (i) => i.name, sortOptions: itemSortOptions, pageSize: 15 });
const { sortKey, sortDir, toggleSort, sortedRows: sortedSnapshots } = useSortable({
  key: 'networth-snapshots',
  rows: snapshots,
  columns: { date: { defaultDir: 'desc' }, total_cents: { defaultDir: 'desc' } },
  defaultSort: { key: 'date', dir: 'asc' }
});

const cards = computed(() => summary.value ? [
  { label: 'Contas', value: summary.value.accounts_cents },
  { label: 'Bens', value: summary.value.assets_cents },
  { label: 'Investimentos', value: summary.value.investments_cents },
  { label: 'Passivos', value: -summary.value.liabilities_cents },
  { label: 'Dívidas/créditos', value: -summary.value.debts_cents },
  { label: 'Património líquido', value: summary.value.total_cents }
] : []);

const chartPoints = computed(() => {
  if (snapshots.value.length < 2) return '';
  const values = snapshots.value.map((s) => s.total_cents);
  const min = Math.min(...values); const max = Math.max(...values);
  const range = max - min || 1;
  return values.map((v, i) => `${(i / (values.length - 1)) * 100},${36 - ((v - min) / range) * 32}`).join(' ');
});

async function load() {
  errorMessage.value = '';
  try {
    [summary.value, snapshots.value] = await Promise.all([netWorthService.summary(), netWorthService.snapshots()]);
  } catch (error) { errorMessage.value = error.message; }
}

const editingItemId = ref(null);
const formOpen = ref(false);
function resetForm() {
  editingItemId.value = null;
  formOpen.value = false;
  Object.assign(form, { name: '', kind: 'ASSET', category: 'OTHER', valueEuros: centsToEuroInput(0) });
}
function startEditItem(item) {
  editingItemId.value = item.id;
  formOpen.value = true;
  Object.assign(form, {
    name: item.name, kind: item.kind, category: item.category || 'OTHER',
    valueEuros: centsToEuroInput(item.value_cents)
  });
}
async function addItem() {
  errorMessage.value = '';
  const cents = parseEurosToCents(form.valueEuros);
  if (cents === null || cents < 0) { errorMessage.value = t('Valor inválido.'); return; }
  const payload = { name: form.name.trim(), kind: form.kind, category: form.category, value_cents: cents };
  await runBusy('item-save', async () => {
    try {
      if (editingItemId.value) await netWorthService.updateItem(editingItemId.value, payload);
      else await netWorthService.createItem(payload);
      resetForm();
      await load();
    } catch (error) { errorMessage.value = error.message; }
  });
}

async function removeItem(item) {
  if (!await confirmDanger(t('Eliminar "{0}" do património?', [item.name]))) return;
  errorMessage.value = '';
  await runBusy(`item-delete:${item.id}`, async () => {
    try {
      await netWorthService.deleteItem(item.id);
      if (editingItemId.value === item.id) resetForm();
      await load();
    } catch (error) { errorMessage.value = error.message; }
  });
}

async function snapshot() {
  errorMessage.value = '';
  await runBusy('snapshot', async () => {
    try { await netWorthService.createSnapshot(); await load(); } catch (error) { errorMessage.value = error.message; }
  });
}

onMounted(load);
import PageHeader from '../components/layout/PageHeader.vue';
import UiButton from '../components/ui/UiButton.vue';
import SortableTh from '../components/SortableTh.vue';
import { useSortable } from '../composables/useSortable.js';
import ErrorSummary from '../components/layout/ErrorSummary.vue';
import ListControls from '../components/layout/ListControls.vue';
</script>

<template>
  <div class="space-y-6">
    <PageHeader :parent-label="t('Avançado')" parent-to="/mais" :title="t('Património líquido')" :description="t('Contas + bens + investimentos − passivos − dívidas, com evolução no tempo.')" />
    <ErrorSummary :message="errorMessage" />

    <p class="text-sm text-muted">{{ t('Valores de hoje ({0}): saldos atuais de todas as contas ativas, bens/passivos manuais e investimentos, menos dívidas e créditos.', [formatDatePt(localTodayISO())]) }}</p>
    <section class="grid grid-cols-2 lg:grid-cols-3 gap-3" :aria-label="t('Resumo do património')">
      <div v-for="card in cards" :key="card.label" class="rounded-xl border border-line bg-surface p-4">
        <p class="text-xs font-medium text-muted">{{ t(card.label) }}</p>
        <p class="mt-1 text-lg font-bold tabular-nums text-ink">{{ formatCents(card.value) }}</p>
      </div>
    </section>

    <section class="rounded-xl border border-line bg-surface p-5 space-y-3" aria-labelledby="evolucao-title">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 id="evolucao-title" class="text-base font-semibold text-ink">{{ t('Evolução (snapshots)') }}</h2>
        <UiButton type="button" :disabled="isBusy('snapshot')" variant="dark" @click="snapshot">{{ isBusy('snapshot') ? t('A registar…') : t('Registar snapshot de hoje') }}</UiButton>
      </div>
      <svg v-if="chartPoints" viewBox="0 0 100 40" class="h-32 w-full" role="img" :aria-label="t('Gráfico de evolução do património líquido')">
        <polyline :points="chartPoints" fill="none" stroke="currentColor" stroke-width="1.5" class="text-primary" />
      </svg>
      <p v-else class="text-sm text-muted">{{ t('Regista snapshots em dias diferentes para veres a evolução.') }}</p>
      <div v-if="snapshots.length" class="overflow-x-auto">
        <table class="w-full text-sm">
          <caption class="sr-only">{{ t('Snapshots do património') }}</caption>
          <thead><tr class="text-left text-xs text-muted"><SortableTh class="py-1 pr-3" column="date" :label="t('Data')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /><SortableTh class="py-1" column="total_cents" align="right" :label="t('Total')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></tr></thead>
          <tbody>
            <tr v-for="snap in sortedSnapshots" :key="snap.id" class="border-t border-line">
              <td class="py-1 pr-3 text-ink-2">{{ snap.date }}</td>
              <td class="py-1 text-right tabular-nums text-ink">{{ formatCents(snap.total_cents) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="rounded-xl border border-line bg-surface p-5 space-y-4" aria-labelledby="bens-title">
      <h2 id="bens-title" class="text-base font-semibold text-ink">{{ t('Bens e passivos manuais') }}</h2>
      <details :open="formOpen" @toggle="formOpen = $event.target.open">
        <summary class="min-h-11 cursor-pointer py-2 text-sm font-semibold text-ink">{{ editingItemId ? t('Editar bem/passivo') : t('Adicionar bem/passivo') }}</summary>
      <form class="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end" @submit.prevent="addItem">
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2 sm:col-span-2">{{ t('Nome') }} <input v-model="form.name" required type="text" :placeholder="t('Ex.: Carro, casa, empréstimo familiar')" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </label>
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Tipo') }} <select v-model="form.kind" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink">
            <option value="ASSET">{{ t('Bem (ativo)') }}</option>
            <option value="LIABILITY">{{ t('Passivo') }}</option>
          </select>
        </label>
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Valor (€)') }} <input v-model="form.valueEuros" required type="text" inputmode="decimal" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </label>
        <span class="flex gap-2">
          <UiButton type="submit" :disabled="isBusy('item-save')" variant="primary">{{ isBusy('item-save') ? t('A guardar…') : editingItemId ? t('Guardar alterações') : t('Adicionar') }}</UiButton>
          <UiButton v-if="editingItemId" type="button" variant="secondary" class="px-3" @click="resetForm">{{ t('Cancelar') }}</UiButton>
        </span>
      </form>
      </details>
      <ListControls
        v-if="summary && summary.items.length"
        v-model:query="itemQuery" v-model:sort-value="itemSort" v-model:page="itemPage"
        :sort-dir="itemSortDir" :sort-options="itemSortOptions" :total="itemTotal" :total-pages="itemPages"
        :search-label="t('Pesquisar bens e passivos')" @toggle-sort-dir="toggleItemSortDir"
      />
      <ul v-if="summary && summary.items.length" class="divide-y divide-line">
        <li v-for="item in visibleItems" :key="item.id" class="flex items-center justify-between gap-3 py-2 text-sm">
          <span class="text-ink">{{ item.name }} <span class="text-muted">({{ item.kind === 'ASSET' ? t('bem') : t('passivo') }})</span></span>
          <span class="flex items-center gap-3">
            <span class="tabular-nums font-medium text-ink">{{ formatCents(item.value_cents) }}</span>
            <UiButton type="button" variant="secondary" class="px-3 text-xs" :aria-label="t('Editar {0}', [item.name])" @click="startEditItem(item)">{{ t('Editar') }}</UiButton>
            <UiButton type="button" :disabled="isBusy(`item-delete:${item.id}`)" variant="secondary" class="px-3 text-xs" :aria-label="t('Eliminar {0}', [item.name])" @click="removeItem(item)">{{ t('Eliminar') }}</UiButton>
          </span>
        </li>
      </ul>
      <p v-else class="text-sm text-muted">{{ t('Sem bens/passivos manuais registados.') }}</p>
    </section>
  </div>
</template>
