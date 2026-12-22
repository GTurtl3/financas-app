<script setup>
// Tabela de movimentos (ecrãs médios/grandes) com paginação.
// Extraída de TransactionsView sem mudar comportamento.
// --- Imports ---
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { Pencil, Users, Trash2, Link2 } from 'lucide-vue-next';
import { formatSignedCents, formatDatePt, getTransactionTypeMeta } from '../../utils/formatters.js';
import SortableTh from '../SortableTh.vue';

// --- Public API ---
defineProps({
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
</script>

<template>
  <div class="hidden bg-surface rounded-xl border border-line shadow-sm overflow-hidden md:block">
    <div class="overflow-x-auto">
      <table class="w-full text-left text-sm">
        <thead class="bg-surface-2 border-b border-line text-xs uppercase text-muted">
          <tr>
            <th class="px-3 py-3 w-10">
              <input
                type="checkbox"
                :checked="allOnPageSelected"
                class="rounded border-line-strong"
                :aria-label="t('Selecionar página')"
                @change="emit('toggle-select-all')"
              />
            </th>
            <SortableTh class="px-4 py-3" column="date" :label="t('Data')" :active-key="sortBy" :direction="sortDir" @sort="emit('sort', $event)" />
            <SortableTh class="px-4 py-3" column="description" :label="t('Descrição')" :active-key="sortBy" :direction="sortDir" @sort="emit('sort', $event)" />
            <SortableTh class="px-4 py-3" column="account" :label="t('Conta')" :active-key="sortBy" :direction="sortDir" @sort="emit('sort', $event)" />
            <SortableTh class="px-4 py-3" column="category" :label="t('Categoria')" :active-key="sortBy" :direction="sortDir" @sort="emit('sort', $event)" />
            <SortableTh class="px-4 py-3" column="type" :label="t('Tipo')" :active-key="sortBy" :direction="sortDir" @sort="emit('sort', $event)" />
            <SortableTh class="px-4 py-3" column="amount" align="right" :label="t('Valor')" :active-key="sortBy" :direction="sortDir" @sort="emit('sort', $event)" />
            <th class="px-4 py-3 text-right">{{ t('Ações') }}</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-line">
          <tr v-if="loading">
            <td colspan="8" class="px-4 py-8 text-center text-muted">{{ t('A carregar movimentos...') }}</td>
          </tr>
          <tr v-else-if="transactions.length === 0">
            <td colspan="8" class="px-4 py-8 text-center text-muted">{{ t('Nenhum movimento encontrado com estes filtros.') }}</td>
          </tr>
          <tr v-for="tx in transactions" :key="tx.id" class="hover:bg-surface-2">
            <td class="px-3 py-3">
              <input
                type="checkbox"
                :checked="isSelected(tx.id)"
                class="rounded border-line-strong"
                @change="emit('toggle-row', tx.id)"
              />
            </td>
            <td class="px-4 py-3 whitespace-nowrap text-ink-2">{{ formatDatePt(tx.date) }}</td>
            <td class="px-4 py-3 max-w-xs">
              <p class="font-medium text-ink truncate" :title="tx.description">{{ tx.description }}</p>
              <p v-if="tx.notes" class="text-xs text-muted truncate">{{ tx.notes }}</p>
              <div v-if="tx.person_name || (tx.tags && tx.tags.length)" class="mt-1 flex flex-wrap gap-1">
                <span v-if="tx.person_name" class="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-xs font-medium">
                  {{ tx.person_name }}
                </span>
                <span
                  v-for="tag in (tx.tags || [])"
                  :key="tag.id"
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-2 text-ink-2 border border-line text-xs font-semibold"
                >
                  <span class="h-2 w-2 rounded-full" :style="{ backgroundColor: tag.color }" aria-hidden="true"></span>
                  #{{ tag.name }}
                </span>
              </div>
            </td>
            <td class="px-4 py-3 whitespace-nowrap text-ink-2">{{ tx.account_name }}</td>
            <td class="px-4 py-3">
              <select
                :value="tx.category_id || ''"
                class="rounded-md border border-line bg-surface px-2 py-1 text-xs text-ink-2 focus:border-primary"
                @change="emit('change-category', tx, $event)"
              >
                <option value="">{{ t('Sem categoria') }}</option>
                <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
              </select>
            </td>
            <td class="px-4 py-3 whitespace-nowrap">
              <span class="px-2 py-0.5 rounded-full text-xs font-medium border" :class="getTransactionTypeMeta(tx.type).badgeClass">
                {{ t(getTransactionTypeMeta(tx.type).label) }}
              </span>
              <span v-if="tx.linked_transaction_id" :title="t('Ligado a outro movimento')" class="ml-1 inline-flex text-muted">
                <Link2 class="w-3.5 h-3.5" />
              </span>
            </td>
            <td class="px-4 py-3 whitespace-nowrap text-right font-semibold" :class="tx.amount >= 0 ? 'text-positive' : 'text-ink'">
              {{ formatSignedCents(tx.amount) }}
            </td>
            <td class="px-4 py-3 whitespace-nowrap text-right">
              <div class="inline-flex items-center gap-1.5">
                <button :aria-label="t('Ligar a outro movimento (Transferência / Reembolso)')"
                  type="button"
                  :title="t('Ligar a outro movimento (Transferência / Reembolso)')"
                  class="p-1.5 rounded-md text-info-ink hover:bg-info-soft"
                  @click="emit('link', tx)"
                >
                  <Link2 class="w-4 h-4" />
                </button>
                <button :aria-label="t('Dividir com pessoas')"
                  type="button"
                  :title="t('Dividir com pessoas')"
                  class="p-1.5 rounded-md text-accent hover:bg-accent-soft"
                  @click="emit('split', tx)"
                >
                  <Users class="w-4 h-4" />
                </button>
                <button :aria-label="t('Editar movimento')"
                  type="button"
                  :title="t('Editar movimento')"
                  class="p-1.5 rounded-md text-ink-2 hover:bg-surface-2"
                  @click="emit('edit', tx)"
                >
                  <Pencil class="w-4 h-4" />
                </button>
                <button :aria-label="t('Eliminar')"
                  type="button"
                  :title="t('Eliminar')"
                  class="p-1.5 rounded-md text-negative hover:bg-negative-soft"
                  @click="emit('delete', tx)"
                >
                  <Trash2 class="w-4 h-4" />
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="px-4 py-3 border-t border-line flex items-center justify-between text-xs text-ink-2">
      <span>{{ t('A mostrar {0} de {1} movimentos', [transactions.length, totalCount]) }}</span>
      <div class="flex gap-2">
        <button
          type="button"
          :disabled="pagination.offset === 0"
          class="rounded-md border border-line-strong px-3 py-1"
          @click="emit('prev')"
        >
{{ t('Anterior') }} </button>
        <button
          type="button"
          :disabled="pagination.offset + pagination.limit >= totalCount"
          class="rounded-md border border-line-strong px-3 py-1"
          @click="emit('next')"
        >
{{ t('Seguinte') }} </button>
      </div>
    </div>
  </div>
</template>
