<script setup>
// Tabela de movimentos (ecrãs médios/grandes) com paginação, em UiDataTable.
// --- Imports ---
import { computed } from 'vue';
import { Pencil, Users, Trash2, Link2 } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
import { formatSignedCents, formatDatePt, getTransactionTypeMeta, maskSensitiveText } from '../../utils/formatters.js';
import SortableTh from '../SortableTh.vue';
import UiBadge from '../ui/UiBadge.vue';
import UiButton from '../ui/UiButton.vue';
import UiCard from '../ui/UiCard.vue';
import UiCheckbox from '../ui/UiCheckbox.vue';
import UiDataTable from '../ui/UiDataTable.vue';
import UiEmptyState from '../ui/UiEmptyState.vue';
import UiLoadingState from '../ui/UiLoadingState.vue';
import UiSelect from '../ui/UiSelect.vue';
const { t } = useI18n();

// --- Public API ---
const props = defineProps({
  transactions: { type: Array, default: () => [] },
  categories: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  sortBy: { type: String, default: 'date' },
  sortDir: { type: String, default: 'desc' },
  allOnPageSelected: { type: Boolean, default: false },
  isSelected: { type: Function, required: true },
  pagination: { type: Object, required: true },
  totalCount: { type: Number, default: 0 }
});
const emit = defineEmits(['toggle-select-all', 'sort', 'toggle-row', 'change-category', 'link', 'split', 'edit', 'delete', 'prev', 'next']);
const someOnPageSelected = computed(() =>
  props.transactions.some((tx) => props.isSelected(tx.id)) && !props.allOnPageSelected
);
const columns = computed(() => [
  { key: 'select', label: '', cellClass: 'px-3 py-3' },
  { key: 'date', label: t('Data'), cellClass: 'whitespace-nowrap text-ink-2' },
  { key: 'description', label: t('Descrição'), cellClass: 'max-w-[14rem] xl:max-w-xs' },
  { key: 'account', label: t('Conta'), cellClass: 'whitespace-nowrap text-ink-2' },
  { key: 'category', label: t('Categoria'), cellClass: 'min-w-[9rem]' },
  { key: 'type', label: t('Tipo'), cellClass: 'whitespace-nowrap' },
  { key: 'amount', label: t('Valor'), align: 'right', cellClass: 'whitespace-nowrap font-semibold' },
  { key: 'actions', label: t('Ações'), align: 'right', cellClass: 'whitespace-nowrap' }
]);
const sortableColumns = ['date', 'description', 'account', 'category', 'type', 'amount'];
</script>

<template>
  <UiCard :padded="false" class="hidden overflow-hidden md:block">
    <UiDataTable :framed="false" :columns="columns" :rows="loading ? [] : transactions"
      :caption="t('Movimentos')">
      <template #head-select>
        <th scope="col" class="w-10 px-3 py-3">
          <UiCheckbox class="min-w-11 justify-center" :model-value="allOnPageSelected"
            :indeterminate="someOnPageSelected" :aria-label="t('Selecionar página')"
            @change="emit('toggle-select-all')" />
        </th>
      </template>
      <template v-for="column in sortableColumns" :key="column" #[`head-${column}`]>
        <SortableTh class="px-4 py-3" :column="column"
          :label="columns.find((c) => c.key === column).label"
          :align="column === 'amount' ? 'right' : 'left'"
          :active-key="sortBy" :direction="sortDir" @sort="emit('sort', $event)" />
      </template>

      <template #empty>
        <UiLoadingState v-if="loading" :label="t('A carregar movimentos...')" />
        <UiEmptyState v-else :title="t('Nenhum movimento encontrado com estes filtros.')" />
      </template>

      <template #cell-select="{ row: tx }">
        <UiCheckbox class="min-w-11 justify-center" :model-value="isSelected(tx.id)"
          :aria-label="t('Selecionar movimento {0}', [maskSensitiveText(tx.description)])"
          @change="emit('toggle-row', tx.id)" />
      </template>
      <template #cell-date="{ row: tx }">{{ formatDatePt(tx.date) }}</template>
      <template #cell-description="{ row: tx }">
        <p class="font-medium text-ink truncate" :title="maskSensitiveText(tx.description)">{{ maskSensitiveText(tx.description) }}</p>
        <p v-if="tx.notes" class="text-xs text-muted truncate">{{ maskSensitiveText(tx.notes) }}</p>
        <div v-if="tx.person_name || (tx.tags && tx.tags.length)" class="mt-1 flex flex-wrap gap-1">
          <UiBadge v-if="tx.person_name" variant="accent">{{ maskSensitiveText(tx.person_name) }}</UiBadge>
          <UiBadge v-for="tag in (tx.tags || [])" :key="tag.id" class="font-semibold">
            <span class="h-2 w-2 rounded-full" :style="{ backgroundColor: tag.color }" aria-hidden="true"></span>
            #{{ tag.name }}
          </UiBadge>
        </div>
      </template>
      <template #cell-account="{ row: tx }">{{ maskSensitiveText(tx.account_name) }}</template>
      <template #cell-category="{ row: tx }">
        <UiSelect :model-value="tx.category_id || ''" :aria-label="t('Categoria de {0}', [maskSensitiveText(tx.description)])"
          input-class="w-full min-w-0 rounded-md border-line px-2 py-1 text-xs text-ink-2 shadow-none"
          @change="(value, event) => emit('change-category', tx, value, event)">
          <option value="">{{ t('Sem categoria') }}</option>
          <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
        </UiSelect>
      </template>
      <template #cell-type="{ row: tx }">
        <UiBadge :class="getTransactionTypeMeta(tx.type).badgeClass">
          {{ getTransactionTypeMeta(tx.type).label }}
        </UiBadge>
        <span v-if="tx.linked_transaction_id" :title="t('Ligado a outro movimento')" class="ml-1 inline-flex text-muted">
          <Link2 class="w-3.5 h-3.5" aria-hidden="true" />
        </span>
      </template>
      <template #cell-amount="{ row: tx }">
        <span class="privacy-sensitive tabular-nums" :class="tx.amount >= 0 ? 'text-positive' : 'text-ink'">{{ formatSignedCents(tx.amount) }}</span>
      </template>
      <template #cell-actions="{ row: tx }">
        <div class="inline-flex items-center gap-1.5">
          <UiButton variant="icon" class="rounded-md text-info-ink hover:bg-info-soft"
            :aria-label="t('Ligar {0} a outro movimento', [maskSensitiveText(tx.description)])"
            :title="t('Ligar {0} a outro movimento', [maskSensitiveText(tx.description)])" @click="emit('link', tx)">
            <Link2 class="w-4 h-4" aria-hidden="true" />
          </UiButton>
          <UiButton variant="icon" class="rounded-md text-accent hover:bg-accent-soft"
            :aria-label="t('Dividir {0} com pessoas', [maskSensitiveText(tx.description)])"
            :title="t('Dividir {0} com pessoas', [maskSensitiveText(tx.description)])" @click="emit('split', tx)">
            <Users class="w-4 h-4" aria-hidden="true" />
          </UiButton>
          <UiButton variant="icon" class="rounded-md text-ink-2 hover:bg-surface-2"
            :aria-label="t('Editar movimento {0}', [maskSensitiveText(tx.description)])"
            :title="t('Editar movimento {0}', [maskSensitiveText(tx.description)])" @click="emit('edit', tx)">
            <Pencil class="w-4 h-4" aria-hidden="true" />
          </UiButton>
          <UiButton variant="icon" class="rounded-md text-negative hover:bg-negative-soft"
            :aria-label="t('Eliminar movimento {0}', [maskSensitiveText(tx.description)])"
            :title="t('Eliminar movimento {0}', [maskSensitiveText(tx.description)])" @click="emit('delete', tx)">
            <Trash2 class="w-4 h-4" aria-hidden="true" />
          </UiButton>
        </div>
      </template>
    </UiDataTable>

    <div class="px-4 py-3 border-t border-line flex items-center justify-between text-xs text-ink-2">
      <span>{{ t('A mostrar {0} de {1} movimentos', [transactions.length, totalCount]) }}</span>
      <div class="flex gap-2">
        <UiButton class="rounded-md px-3 py-1" :disabled="pagination.offset === 0"
          @click="emit('prev')">{{ t('Anterior') }}</UiButton>
        <UiButton class="rounded-md px-3 py-1"
          :disabled="pagination.offset + pagination.limit >= totalCount"
          @click="emit('next')">{{ t('Seguinte') }}</UiButton>
      </div>
    </div>
  </UiCard>
</template>
