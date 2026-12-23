<script setup>
// Painel de faturas do Planeamento (extraído de PlanningView):
// formulário + lista; as ações são emitidas para a vista tratar.
import { Check, Pencil, Plus, Trash2 } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
import { formatDatePt, formatSignedCents } from '../../utils/formatters.js';
import ListControls from '../layout/ListControls.vue';
import UiButton from '../ui/UiButton.vue';
import UiInput from '../ui/UiInput.vue';
import UiSelect from '../ui/UiSelect.vue';
import UiBadge from '../ui/UiBadge.vue';
import UiCard from '../ui/UiCard.vue';

const { t } = useI18n();
defineProps({
  form: { type: Object, required: true },
  accounts: { type: Array, default: () => [] },
  categories: { type: Array, default: () => [] },
  tags: { type: Array, default: () => [] },
  people: { type: Array, default: () => [] },
  items: { type: Array, default: () => [] },
  visibleItems: { type: Array, default: () => [] },
  editingId: { type: [Number, String], default: null },
  busyKeys: { type: Object, default: () => new Set() },
  query: { type: String, default: '' },
  sortValue: { type: String, default: '' },
  sortDir: { type: String, default: 'asc' },
  sortOptions: { type: Array, default: () => [] },
  page: { type: Number, default: 1 },
  total: { type: Number, default: 0 },
  totalPages: { type: Number, default: 1 },
  statusLabel: { type: Object, required: true }
});
const emit = defineEmits(['submit', 'reset', 'set-status', 'edit', 'remove',
  'update:query', 'update:sortValue', 'update:page', 'toggle-sort-dir']);
</script>

<template>
  <section class="space-y-4">
    <UiCard as="form" :padded="false"
      class="bg-surface-2 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end"
      @submit.prevent="emit('submit')"
    >
      <div>
        <UiInput id="bill-name" v-model="form.name" type="text" required :placeholder="t('Ex.: Eletricidade, IMI')" :label="t('Nome')" label-class="text-xs" class="w-full" />
      </div>
      <div>
        <UiInput id="bill-amount" v-model="form.amountEuros" type="text" inputmode="decimal" required placeholder="-45,00" :label="t('Valor (€, negativo = a pagar)')" label-class="text-xs" class="w-full" />
      </div>
      <div>
        <UiInput id="bill-due" v-model="form.due_date" type="date" required :label="t('Prazo')" label-class="text-xs" class="w-full" />
      </div>
      <div>
        <UiSelect id="bill-account" v-model="form.account_id" :label="t('Conta')" label-class="text-xs" class="w-full">
          <option value="">{{ t('(Qualquer)') }}</option>
          <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
        </UiSelect>
      </div>
      <div>
        <UiSelect id="bill-category" v-model="form.category_id" :label="t('Categoria')" label-class="text-xs" class="w-full">
          <option value="">{{ t('(Nenhuma)') }}</option>
          <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
        </UiSelect>
      </div>
      <div>
        <UiSelect id="bill-tag" v-model="form.tag_id" :label="t('Tag')" label-class="text-xs" class="w-full">
          <option value="">{{ t('(Nenhuma)') }}</option>
          <option v-for="tag in tags" :key="tag.id" :value="tag.id">#{{ tag.name }}</option>
        </UiSelect>
      </div>
      <div>
        <UiSelect id="bill-person" v-model="form.person_id" :label="t('Perfil')" label-class="text-xs" class="w-full">
          <option value="">{{ t('(Nenhum)') }}</option>
          <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
        </UiSelect>
      </div>
      <div class="flex gap-2">
        <UiButton variant="primary" type="submit" :disabled="busyKeys.has('bill-save')" :loading="busyKeys.has('bill-save')" class="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover">
          <Plus class="w-4 h-4" aria-hidden="true" /> {{ editingId ? t('Atualizar') : t('Adicionar fatura') }}
        </UiButton>
        <UiButton v-if="editingId" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 text-xs text-ink-2" @click="emit('reset')">
{{ t('Cancelar') }} </UiButton>
      </div>
    </UiCard>

    <ListControls
      v-if="items.length"
      :query="query" :sort-value="sortValue" :page="page" @update:query="emit('update:query', $event)" @update:sort-value="emit('update:sortValue', $event)" @update:page="emit('update:page', $event)"
      :sort-dir="sortDir" :sort-options="sortOptions" :total="total" :total-pages="totalPages"
      :search-label="t('Pesquisar faturas')" @toggle-sort-dir="emit('toggle-sort-dir')"
    />
    <UiCard as="div" :padded="false" class="overflow-hidden">
      <p v-if="items.length === 0" class="p-6 text-sm text-muted text-center">{{ t('Sem faturas registadas.') }}</p>
      <ul v-else class="divide-y divide-line">
        <li v-for="bill in visibleItems" :key="bill.id" class="px-4 sm:px-5 py-3 flex items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm font-medium text-ink truncate">
              {{ bill.name }}
              <UiBadge variant="neutral" :class="bill.effective_status === 'OVERDUE'
                  ? 'bg-negative-soft text-negative'
                  : bill.effective_status === 'PAID'
                    ? 'bg-positive-soft text-positive-strong'
                    : 'bg-surface-2 text-ink-2'" class="ml-1 font-semibold">{{ statusLabel[bill.effective_status] }}</UiBadge>
            </p>
            <p class="text-xs text-muted">
{{ t('Prazo') }} {{ formatDatePt(bill.due_date) }}
              <template v-if="bill.account_name"> · {{ bill.account_name }}</template>
              <template v-if="bill.recurring_name"> {{ t('· de') }} {{ bill.recurring_name }}</template>
            </p>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <span class="mr-2 text-sm font-semibold tabular-nums" :class="bill.amount >= 0 ? 'text-positive' : 'text-ink'">
              {{ formatSignedCents(bill.amount) }}
            </span>
            <UiButton variant="ghost"
              v-if="bill.status === 'PENDING'"
             
              class="min-h-[44px] inline-flex items-center gap-1 rounded-lg bg-positive-soft px-2.5 text-xs font-semibold text-positive-strong hover:bg-positive-soft"
              :disabled="busyKeys.has(`bill-status:${bill.id}`)" :aria-label="t('Marcar fatura {0} como paga', [bill.name])"
              @click="emit('set-status', bill, 'PAID')"
            >
              <Check class="w-4 h-4" aria-hidden="true" /> {{ t('Paga') }} </UiButton>
            <UiButton variant="ghost" :aria-label="t('Editar fatura {0}', [bill.name])" class="px-0 py-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-muted hover:text-ink" @click="emit('edit', bill)">
              <Pencil class="w-4 h-4" aria-hidden="true" />
            </UiButton>
            <UiButton variant="ghost" :disabled="busyKeys.has(`bill-delete:${bill.id}`)" :aria-label="t('Eliminar fatura {0}', [bill.name])" class="px-0 py-0 min-w-11 min-h-11 flex items-center justify-center text-muted hover:text-negative" @click="emit('remove', bill)">
              <Trash2 class="w-4 h-4" aria-hidden="true" />
            </UiButton>
          </div>
        </li>
      </ul>
    </UiCard>
  </section>
</template>
