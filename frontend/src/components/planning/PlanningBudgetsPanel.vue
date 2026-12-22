<script setup>
// Painel de orçamentos do Planeamento (extraído de PlanningView): formulário
// + lista; guardar/editar/eliminar são emitidos para a vista tratar.
import { Pencil, Trash2 } from 'lucide-vue-next';
import { RouterLink } from 'vue-router';
import { useI18n } from '../../i18n/index.js';
import { centsToEuroInput, formatCents, formatLocaleNumber, formatSignedCents } from '../../utils/formatters.js';
import ListControls from '../layout/ListControls.vue';

const { t } = useI18n();
defineProps({
  form: { type: Object, required: true },
  categories: { type: Array, default: () => [] },
  tags: { type: Array, default: () => [] },
  budgetStatus: { type: Object, default: null },
  visibleBudgets: { type: Array, default: () => [] },
  editingBudgetId: { type: [Number, String], default: null },
  busyKeys: { type: Object, default: () => new Set() },
  query: { type: String, default: '' },
  sortValue: { type: String, default: '' },
  sortDir: { type: String, default: 'asc' },
  sortOptions: { type: Array, default: () => [] },
  page: { type: Number, default: 1 },
  total: { type: Number, default: 0 },
  totalPages: { type: Number, default: 1 },
  transactionsLink: { type: Function, required: true }
});
const emit = defineEmits(['submit', 'reset', 'edit', 'remove', 'update:query', 'update:sortValue', 'update:page', 'toggle-sort-dir']);
</script>

<template>
  <section class="space-y-4">
    <form
      class="bg-surface-2 rounded-xl border border-line p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end"
      @submit.prevent="emit('submit')"
    >
      <div>
        <label for="budget-target-type" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Tipo') }}</label>
        <select id="budget-target-type" v-model="form.targetType" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
          <option value="CATEGORY">{{ t('Categoria') }}</option>
          <option value="TAG">{{ t('Tag') }}</option>
        </select>
      </div>
      <div v-if="form.targetType === 'CATEGORY'">
        <label for="budget-category" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Categoria') }}</label>
        <select id="budget-category" v-model="form.category_id" required class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
          <option value="">{{ t('Escolher…') }}</option>
          <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
        </select>
      </div>
      <div v-else>
        <label for="budget-tag" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Tag') }}</label>
        <select id="budget-tag" v-model="form.tag_id" required class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
          <option value="">{{ t('Escolher…') }}</option>
          <option v-for="tag in tags" :key="tag.id" :value="tag.id">#{{ tag.name }}</option>
        </select>
      </div>
      <div>
        <label for="budget-limit" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Limite mensal (€)') }}</label>
        <input id="budget-limit" v-model="form.limitEuros" type="text" inputmode="decimal" required :placeholder="centsToEuroInput(30000)" class="w-full min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
      </div>
      <label class="inline-flex min-h-[44px] items-center gap-2 text-xs font-medium text-ink-2 cursor-pointer">
        <input v-model="form.rollover_enabled" type="checkbox" class="rounded border-line-strong" />
{{ t('Rollover do mês anterior') }} </label>
      <div class="flex gap-2">
        <button type="submit" :disabled="busyKeys.has('budget-save')" class="flex-1 min-h-[44px] rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover">
          {{ busyKeys.has('budget-save') ? t('A guardar…') : editingBudgetId ? t('Atualizar') : t('Criar orçamento') }}
        </button>
        <button v-if="editingBudgetId" type="button" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 text-xs text-ink-2" @click="emit('reset')">
{{ t('Cancelar') }} </button>
      </div>
    </form>

    <p v-if="budgetStatus" class="text-sm text-muted">{{ t('Âmbito: despesas de {0} (mês atual), por categoria/tag.', [budgetStatus.month]) }}</p>
    <p v-if="budgetStatus && budgetStatus.items.length === 0" class="bg-surface rounded-xl border border-line p-6 text-sm text-muted text-center">
{{ t('Sem orçamentos. Define um limite mensal por categoria ou tag.') }} </p>
    <ListControls
      v-if="budgetStatus && budgetStatus.items.length"
      :query="query" :sort-value="sortValue" :page="page" @update:query="emit('update:query', $event)" @update:sort-value="emit('update:sortValue', $event)" @update:page="emit('update:page', $event)"
      :sort-dir="sortDir" :sort-options="sortOptions" :total="total" :total-pages="totalPages"
      :search-label="t('Pesquisar orçamentos')" @toggle-sort-dir="emit('toggle-sort-dir')"
    />
    <div v-if="budgetStatus && budgetStatus.items.length" class="grid grid-cols-1 lg:grid-cols-2 gap-3">
      <article
        v-for="item in visibleBudgets"
        :key="item.id"
        class="bg-surface rounded-xl border border-line p-4 shadow-sm space-y-2"
      >
        <div class="flex items-start justify-between gap-3">
          <div>
            <h3 class="text-sm font-semibold text-ink">
              {{ item.name }}
              <span
                v-if="item.alert !== 'OK'"
                class="ml-1 rounded-full px-2 py-0.5 text-xs font-semibold"
                :class="item.alert === 'EXCEEDED'
                  ? 'bg-negative-soft text-negative'
                  : 'bg-warning-soft text-warning-ink'"
              >{{ item.alert === 'EXCEEDED' ? t('Limite excedido') : t('≥80% do limite') }}</span>
            </h3>
            <p class="text-xs text-muted">
              {{ t('{0} de {1}', [formatCents(item.spent), formatCents(item.effective_limit)]) }}
              <template v-if="item.rollover"> {{ t('(inclui rollover') }} {{ formatSignedCents(item.rollover) }})</template>
            </p>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" :aria-label="t('Editar orçamento {0}', [item.name])" class="min-w-[44px] min-h-[44px] flex items-center justify-center text-muted hover:text-ink" @click="emit('edit', item)">
              <Pencil class="w-4 h-4" aria-hidden="true" />
            </button>
            <button type="button" :disabled="busyKeys.has(`budget-delete:${item.id}`)" :aria-label="t('Eliminar orçamento {0}', [item.name])" class="min-w-11 min-h-11 flex items-center justify-center text-muted hover:text-negative" @click="emit('remove', item)">
              <Trash2 class="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div
          class="h-2.5 rounded-full bg-surface-2 overflow-hidden"
          role="progressbar"
          :aria-valuenow="Math.min(item.percent, 100)"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="t('Progresso do orçamento {0}: {1}%', [item.name, item.percent])"
        >
          <div
            class="h-full rounded-full transition-all"
            :class="item.alert === 'EXCEEDED'
              ? 'bg-negative-solid'
              : item.alert === 'WARNING' ? 'bg-warning-solid' : 'bg-positive'"
            :style="{ width: `${Math.min(item.percent, 100)}%` }"
          ></div>
        </div>
        <p class="text-xs text-muted">
          {{ formatLocaleNumber(item.percent, 1) }}{{ t('% · restam') }} {{ formatCents(item.remaining) }}
          <template v-if="item.days_left > 0">
            {{ t('· podes gastar') }} <strong class="text-ink-2">{{ t('{0}/dia', [formatCents(item.daily_allowance)]) }}</strong>
            {{ t('nos próximos {0} dias', [item.days_left]) }}
          </template>
        </p>
        <p>
          <RouterLink :to="transactionsLink(item)" class="text-xs font-medium text-accent underline" :aria-label="t('Ver movimentos de {0} em {1}', [item.name, budgetStatus.month])">{{ t('Ver movimentos deste mês') }}</RouterLink>
        </p>
      </article>
    </div>
  </section>
</template>
