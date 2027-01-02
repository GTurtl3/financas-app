<script setup>
// Painel de recorrentes do Planeamento (extraído de PlanningView):
// formulário + lista; as ações são emitidas para a vista tratar.
import { Pencil, Trash2 } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
import { formatDatePt, formatSignedCents, maskSensitiveText } from '../../utils/formatters.js';
import ListControls from '../layout/ListControls.vue';
import UiButton from '../ui/UiButton.vue';
import UiCheckbox from '../ui/UiCheckbox.vue';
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
  periodicityLabel: { type: Object, required: true }
});
const emit = defineEmits(['submit', 'reset', 'generate-bill', 'edit', 'remove',
  'update:query', 'update:sortValue', 'update:page', 'toggle-sort-dir']);
</script>

<template>
  <section class="space-y-4">
    <UiCard as="form" :padded="false"
      class="bg-surface-2 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end"
      @submit.prevent="emit('submit')"
    >
      <div>
        <UiInput id="rec-name" v-model="form.name" type="text" required :placeholder="t('Ex.: Netflix, Renda, Salário')" :label="t('Nome')" label-class="text-xs" class="w-full" />
      </div>
      <div>
        <UiInput id="rec-amount" v-model="form.amountEuros" type="text" inputmode="decimal" required placeholder="-12,99" :label="t('Valor (€, negativo = despesa)')" label-class="text-xs" class="w-full" />
      </div>
      <div>
        <UiSelect id="rec-periodicity" v-model="form.periodicity" :label="t('Periodicidade')" label-class="text-xs" class="w-full">
          <option value="WEEKLY">{{ t('Semanal') }}</option>
          <option value="MONTHLY">{{ t('Mensal') }}</option>
          <option value="QUARTERLY">{{ t('Trimestral') }}</option>
          <option value="YEARLY">{{ t('Anual') }}</option>
        </UiSelect>
      </div>
      <div>
        <UiInput id="rec-next" v-model="form.next_due_date" type="date" required :label="t('Próxima data')" label-class="text-xs" class="w-full" />
      </div>
      <div>
        <UiSelect id="rec-account" v-model="form.account_id" :label="t('Conta')" label-class="text-xs" class="w-full">
          <option value="">{{ t('(Qualquer)') }}</option>
          <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
        </UiSelect>
      </div>
      <div>
        <UiSelect id="rec-category" v-model="form.category_id" :label="t('Categoria')" label-class="text-xs" class="w-full">
          <option value="">{{ t('(Nenhuma)') }}</option>
          <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
        </UiSelect>
      </div>
      <div>
        <UiSelect id="rec-tag" v-model="form.tag_id" :label="t('Tag')" label-class="text-xs" class="w-full">
          <option value="">{{ t('(Nenhuma)') }}</option>
          <option v-for="tag in tags" :key="tag.id" :value="tag.id">#{{ tag.name }}</option>
        </UiSelect>
      </div>
      <div>
        <UiSelect id="rec-person" v-model="form.person_id" :label="t('Perfil')" label-class="text-xs" class="w-full">
          <option value="">{{ t('(Nenhum)') }}</option>
          <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
        </UiSelect>
      </div>
      <div class="sm:col-span-2">
        <UiInput id="rec-keywords" v-model="form.match_keywords" type="text" :placeholder="t('Ex.: NETFLIX, NETFLIX.COM')" :label="t('Palavras-chave p/ reconciliação (separadas por vírgula)')" label-class="text-xs" class="w-full" />
      </div>
      <UiCheckbox v-model="form.is_active" class="inline-flex items-center gap-2 text-xs font-medium text-ink-2">{{ t('Ativo') }} </UiCheckbox>
      <div class="flex gap-2">
        <UiButton variant="primary" type="submit" :disabled="busyKeys.has('recurring-save')" :loading="busyKeys.has('recurring-save')" class="flex-1 min-h-[44px] rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover">
          {{ busyKeys.has('recurring-save') ? t('A guardar…') : editingId ? t('Atualizar') : t('Adicionar') }}
        </UiButton>
        <UiButton v-if="editingId" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 text-xs text-ink-2" @click="emit('reset')">
{{ t('Cancelar') }} </UiButton>
      </div>
    </UiCard>

    <ListControls
      v-if="items.length"
      :query="query" :sort-value="sortValue" :page="page" @update:query="emit('update:query', $event)" @update:sort-value="emit('update:sortValue', $event)" @update:page="emit('update:page', $event)"
      :sort-dir="sortDir" :sort-options="sortOptions" :total="total" :total-pages="totalPages"
      :search-label="t('Pesquisar recorrentes')" @toggle-sort-dir="emit('toggle-sort-dir')"
    />
    <UiCard as="div" :padded="false" class="overflow-hidden">
      <p v-if="items.length === 0" class="p-6 text-sm text-muted text-center">
{{ t('Sem pagamentos recorrentes. Adiciona subscrições, renda, salário…') }} </p>
      <ul v-else class="divide-y divide-line">
        <li v-for="item in visibleItems" :key="item.id" class="px-4 sm:px-5 py-3 flex items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm font-medium text-ink truncate">
              {{ item.name }}
              <UiBadge variant="neutral" v-if="!item.is_active" class="ml-1">{{ t('Inativo') }}</UiBadge>
            </p>
            <p class="text-xs text-muted">
              {{ periodicityLabel[item.periodicity] }} {{ t('· próxima') }} {{ formatDatePt(item.next_due_date) }}
              <template v-if="item.account_name"> · {{ item.account_name }}</template>
              <template v-if="item.category_name"> · {{ maskSensitiveText(item.category_name) }}</template>
              <template v-if="item.tag_name"> · #{{ item.tag_name }}</template>
            </p>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <span
              class="mr-2 text-sm font-semibold tabular-nums"
              :class="item.amount >= 0 ? 'text-positive' : 'text-ink'"
            >{{ formatSignedCents(item.amount) }}</span>
            <UiButton class="min-h-[44px] rounded-lg border border-line-strong px-2.5 text-xs text-ink-2 hover:bg-surface-2" :disabled="busyKeys.has(`generate-bill:${item.id}`)" :aria-label="t('Gerar fatura de {0}', [item.name])" @click="emit('generate-bill', item)">
{{ t('Gerar fatura') }} </UiButton>
            <UiButton variant="ghost" :aria-label="t('Editar {0}', [item.name])" class="px-0 py-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-muted hover:text-ink" @click="emit('edit', item)">
              <Pencil class="w-4 h-4" aria-hidden="true" />
            </UiButton>
            <UiButton variant="ghost" :disabled="busyKeys.has(`recurring-delete:${item.id}`)" :aria-label="t('Eliminar {0}', [item.name])" class="px-0 py-0 min-w-11 min-h-11 flex items-center justify-center text-muted hover:text-negative" @click="emit('remove', item)">
              <Trash2 class="w-4 h-4" aria-hidden="true" />
            </UiButton>
          </div>
        </li>
      </ul>
    </UiCard>
  </section>
</template>
