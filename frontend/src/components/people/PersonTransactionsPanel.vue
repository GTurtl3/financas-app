<script setup>
// Movimentos associados ao perfil (extraído de PersonDetailPanel):
// pesquisa, ordenação e paginação local; ações emitidas para a vista.
import { computed, ref, watch } from 'vue';
import { Pencil, Unlink } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
import { formatCents, formatDatePt, getTransactionTypeMeta, maskSensitiveText } from '../../utils/formatters.js';
import SortableTh from '../SortableTh.vue';
import { useSortable } from '../../composables/useSortable.js';
import UiButton from '../ui/UiButton.vue';
import UiInput from '../ui/UiInput.vue';
import UiDataTable from '../ui/UiDataTable.vue';
import UiBadge from '../ui/UiBadge.vue';
import UiCard from '../ui/UiCard.vue';

const { t } = useI18n();
const props = defineProps({ person: { type: Object, required: true } });
const emit = defineEmits(['open-link-transactions', 'edit-transaction', 'unlink-transaction']);
const txQuery = ref('');
const txLimit = ref(25);
watch(() => props.person.id, () => { txQuery.value = ''; txLimit.value = 25; });
const { sortKey, sortDir, toggleSort, sortedRows: sortedTransactions } = useSortable({
  key: 'person-detail-transactions',
  rows: () => {
    const needle = txQuery.value.trim().toLowerCase();
    const list = props.person.linked_transactions ?? [];
    return needle ? list.filter((item) => `${item.description} ${item.account_name || ''} ${item.category_name || ''}`.toLowerCase().includes(needle)) : list;
  },
  columns: {
    date: { defaultDir: 'desc' }, description: {}, account_name: {},
    category_name: { get: (item) => item.category_name || null }, type: {},
    amount: { defaultDir: 'desc' }
  },
  defaultSort: { key: 'date', dir: 'desc' }
});
const tableColumns = computed(() => [
  { key: 'date', label: '', cellClass: 'px-4 py-2.5 whitespace-nowrap text-xs text-ink-2' },
  { key: 'description', label: '', cellClass: 'px-4 py-2.5 text-xs font-medium text-ink' },
  { key: 'account_name', label: '', cellClass: 'px-4 py-2.5 whitespace-nowrap text-xs text-ink-2' },
  { key: 'category_name', label: '', cellClass: 'px-4 py-2.5 whitespace-nowrap text-xs text-ink-2' },
  { key: 'type', label: '', cellClass: 'px-4 py-2.5 whitespace-nowrap' },
  { key: 'amount', label: '', align: 'right', cellClass: 'px-4 py-2.5 whitespace-nowrap text-xs font-bold' },
  { key: 'actions', label: t('Ações'), align: 'right', headClass: 'px-4 py-2.5', cellClass: 'px-4 py-2.5 whitespace-nowrap' }
]);
const visibleTransactions = computed(() => sortedTransactions.value.slice(0, txLimit.value));
</script>

<template>
  <!-- Movimentos Associados Diretamente -->
  <UiCard as="div" :padded="false" class="overflow-hidden">
    <div class="px-5 py-3.5 border-b border-line flex items-center justify-between">
      <h3 class="text-sm font-semibold text-ink">
{{ t('Movimentos Associados (') }}{{ person.linked_transactions?.length || 0 }})
      </h3>
      <UiButton variant="ghost"
       
        class="px-0 py-0 text-xs font-medium text-positive hover:underline"
        @click="emit('open-link-transactions')"
      >
{{ t('+ Associar em lote') }} </UiButton>
    </div>

    <div v-if="!person.linked_transactions || person.linked_transactions.length === 0" class="p-5 text-sm text-muted text-center">
{{ t('Ainda não existem movimentos associados diretamente a') }} {{ person.name }}.
    </div>

    <div v-else>
      <div class="px-5 py-3">
        <UiInput v-model="txQuery" type="search" class="max-w-sm" :label="t('Pesquisar movimentos associados')" label-class="text-xs" :placeholder="t('Pesquisar movimentos associados')" />
        <p class="mt-1 text-xs text-muted" role="status">{{ t('A mostrar {0} de {1} movimentos associados (desde sempre).', [visibleTransactions.length, sortedTransactions.length]) }}</p>
      </div>
      <UiDataTable plain :columns="tableColumns" :rows="visibleTransactions"
        :row-class="() => 'hover:bg-surface-2'"
        head-class="bg-surface-2 border-b border-line text-xs uppercase text-muted"
        :caption="t('Movimentos Associados (') + (person.linked_transactions?.length || 0) + ')'">
        <template #head-date><SortableTh class="px-4 py-2.5" column="date" :label="t('Data')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></template>
        <template #head-description><SortableTh class="px-4 py-2.5" column="description" :label="t('Descrição')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></template>
        <template #head-account_name><SortableTh class="px-4 py-2.5" column="account_name" :label="t('Conta')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></template>
        <template #head-category_name><SortableTh class="px-4 py-2.5" column="category_name" :label="t('Categoria')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></template>
        <template #head-type><SortableTh class="px-4 py-2.5" column="type" :label="t('Tipo')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></template>
        <template #head-amount><SortableTh class="px-4 py-2.5" column="amount" align="right" :label="t('Valor')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" /></template>
        <template #cell-date="{ row: tx }">{{ formatDatePt(tx.date) }}</template>
        <template #cell-description="{ row: tx }">
          <span class="block max-w-xs truncate" :title="maskSensitiveText(tx.description)">{{ maskSensitiveText(tx.description) }}</span>
        </template>
        <template #cell-account_name="{ row: tx }">{{ maskSensitiveText(tx.account_name) }}</template>
        <template #cell-category_name="{ row: tx }">{{ maskSensitiveText(tx.category_name) || t('Sem categoria') }}</template>
        <template #cell-type="{ row: tx }">
          <UiBadge variant="neutral" :class="getTransactionTypeMeta(tx.type).badgeClass">{{ getTransactionTypeMeta(tx.type).label }}</UiBadge>
        </template>
        <template #cell-amount="{ row: tx }">
          <span :class="tx.amount >= 0 ? 'text-positive' : 'text-ink'">{{ formatCents(tx.amount) }}</span>
        </template>
        <template #cell-actions="{ row: tx }">
          <div class="inline-flex items-center gap-1">
            <UiButton variant="icon" :aria-label="t('Editar movimento {0}', [maskSensitiveText(tx.description)])" :title="t('Editar movimento')" class="p-1 rounded text-muted hover:bg-surface-2 hover:text-ink" @click="emit('edit-transaction', tx)">
              <Pencil class="w-3.5 h-3.5" />
            </UiButton>
            <UiButton variant="icon" :aria-label="t('Desassociar {0} deste perfil', [maskSensitiveText(tx.description)])" :title="t('Desassociar deste perfil')" class="p-1 rounded text-muted hover:bg-negative-soft hover:text-negative" @click="emit('unlink-transaction', tx)">
              <Unlink class="w-3.5 h-3.5" />
            </UiButton>
          </div>
        </template>
      </UiDataTable>
      <div v-if="sortedTransactions.length > visibleTransactions.length" class="px-5 py-3">
        <UiButton class="min-h-11 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" @click="txLimit += 25">{{ t('Mostrar mais movimentos') }}</UiButton>
      </div>
    </div>
  </UiCard>
</template>
