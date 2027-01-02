<script setup>
// Resumo de dívidas por pessoa em UiDataTable (ordenável, âmbito fixo).
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from '../../i18n/index.js';
import { formatCents, maskSensitiveText } from '../../utils/formatters.js';
import { useSortable } from '../../composables/useSortable.js';
import SortableTh from '../SortableTh.vue';
import UiDataTable from '../ui/UiDataTable.vue';
import UiEmptyState from '../ui/UiEmptyState.vue';
const { t } = useI18n();

const props = defineProps({
  people: { type: Array, default: () => [] }
});
const { sortKey, sortDir, toggleSort, sortedRows: sortedPeople } = useSortable({
  key: 'stats-people',
  rows: () => props.people,
  columns: {
    name: {},
    owed_to_me_total: { defaultDir: 'desc' },
    paid_me_total: { defaultDir: 'desc' },
    i_owe_total: { defaultDir: 'desc' },
    i_paid_total: { defaultDir: 'desc' },
    net_balance: { defaultDir: 'desc' }
  },
  defaultSort: { key: 'name', dir: 'asc' }
});
const columns = computed(() => [
  { key: 'name', label: t('Pessoa'), cellClass: 'px-4 py-2.5 font-medium text-ink' },
  { key: 'owed_to_me_total', label: t('Devem-me'), align: 'right', cellClass: 'px-4 py-2.5 text-ink-2' },
  { key: 'paid_me_total', label: t('Já Pagou'), align: 'right', cellClass: 'px-4 py-2.5 text-ink-2' },
  { key: 'i_owe_total', label: t('Eu Devo'), align: 'right', cellClass: 'px-4 py-2.5 text-ink-2' },
  { key: 'i_paid_total', label: t('Já Paguei'), align: 'right', cellClass: 'px-4 py-2.5 text-ink-2' },
  { key: 'net_balance', label: t('Saldo Líquido'), align: 'right', cellClass: 'px-4 py-2.5 font-bold' }
]);
</script>

<template>
  <details class="bg-surface rounded-xl border border-line shadow-xs overflow-hidden">
    <summary class="min-h-11 cursor-pointer px-5 py-4 text-base font-semibold text-ink">{{ t('Resumo de Dívidas por Pessoa') }}</summary>
    <div class="px-5 py-4 border-b border-line flex items-center justify-between">
      <div>
        <h2 class="text-base font-semibold text-ink">{{ t('Resumo de Dívidas por Pessoa') }}</h2>
        <p class="text-xs text-muted">{{ t('Âmbito: desde sempre, todas as contas (não segue o filtro de período/conta acima).') }}</p>
      </div>
      <RouterLink to="/pessoas" class="text-xs font-medium text-positive hover:underline">{{ t('Gerir pessoas →') }}</RouterLink>
    </div>

    <UiEmptyState v-if="people.length === 0" class="m-4" :title="t('Sem pessoas registadas.')" />
    <UiDataTable v-else :framed="false" :columns="columns" :rows="sortedPeople"
      :caption="t('Resumo de Dívidas por Pessoa')">
      <template v-for="column in columns" :key="column.key" #[`head-${column.key}`]>
        <SortableTh class="px-4 py-2.5" :column="column.key" :label="column.label"
          :align="column.align || 'left'" :active-key="sortKey" :direction="sortDir"
          @sort="toggleSort" />
      </template>
      <template #cell-name="{ row: p }">{{ maskSensitiveText(p.name) }}</template>
      <template #cell-owed_to_me_total="{ row: p }">{{ formatCents(p.owed_to_me_total) }}</template>
      <template #cell-paid_me_total="{ row: p }">{{ formatCents(p.paid_me_total) }}</template>
      <template #cell-i_owe_total="{ row: p }">{{ formatCents(p.i_owe_total) }}</template>
      <template #cell-i_paid_total="{ row: p }">{{ formatCents(p.i_paid_total) }}</template>
      <template #cell-net_balance="{ row: p }">
        <span :class="p.net_balance > 0 ? 'text-positive' : p.net_balance < 0 ? 'text-negative' : 'text-muted'">
          {{ formatCents(p.net_balance) }}
        </span>
      </template>
    </UiDataTable>
  </details>
</template>
