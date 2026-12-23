<script setup>
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
// Props & Emits
const props = defineProps({
  filters: { type: Object, required: true },
  accounts: { type: Array, default: () => [] },
  categories: { type: Array, default: () => [] },
  people: { type: Array, default: () => [] },
  tags: { type: Array, default: () => [] }
});

const emit = defineEmits(['apply', 'reset']);
// Anos desde 1990 (histórico antigo importado também é filtrável).
const years = Array.from({ length: new Date().getFullYear() - 1989 }, (_, i) => new Date().getFullYear() - i);

// Helper Methods
import { computed, onUnmounted, ref } from 'vue';
const dateError = computed(() =>
  props.filters.startDate && props.filters.endDate && props.filters.startDate > props.filters.endDate
    ? t('A data de início é posterior à data de fim.')
    : ''
);
let searchTimer = null;
function triggerApply() {
  if (dateError.value) return; // intervalo inválido nunca é aplicado em silêncio
  emit('apply');
}
// Pesquisa automática com debounce (como os outros filtros), Enter imediato.
function onSearchInput() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(triggerApply, 350);
}
function onYearChange() {
  // Ano e datas são alternativas: escolher ano limpa as datas (visível).
  if (props.filters.year) { props.filters.startDate = ''; props.filters.endDate = ''; }
  triggerApply();
}
function onDateChange() {
  if (props.filters.startDate || props.filters.endDate) props.filters.year = '';
  triggerApply();
}
onUnmounted(() => clearTimeout(searchTimer));

function triggerReset() {
  emit('reset');
}
</script>

<template>
  <div class="bg-surface rounded-xl border border-line p-4 shadow-sm space-y-3">
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
      <input :aria-label="t('Pesquisar descrição')"
        v-model="props.filters.search"
        type="text"
        :placeholder="t('Pesquisar descrição...')"
        class="lg:col-span-2 rounded-lg border border-line-strong px-3 py-2 text-sm focus:border-primary"
        @input="onSearchInput"
        @keyup.enter="triggerApply"
      />

      <select
        v-model="props.filters.accountId"
        :aria-label="t('Filtrar por conta')"
        class="rounded-lg border border-line-strong px-3 py-2 text-sm bg-surface focus:border-primary"
        @change="triggerApply"
      >
        <option value="">{{ t('Todas as contas') }}</option>
        <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
      </select>

      <select
        v-model="props.filters.categoryId"
        :aria-label="t('Filtrar por categoria')"
        class="rounded-lg border border-line-strong px-3 py-2 text-sm bg-surface focus:border-primary"
        @change="triggerApply"
      >
        <option value="">{{ t('Todas as categorias') }}</option>
        <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
      </select>

      <select
        v-model="props.filters.type"
        :aria-label="t('Filtrar por tipo')"
        class="rounded-lg border border-line-strong px-3 py-2 text-sm bg-surface focus:border-primary"
        @change="triggerApply"
      >
        <option value="">{{ t('Todos os tipos') }}</option>
        <option value="EXPENSE">{{ t('Despesa') }}</option>
        <option value="INCOME">{{ t('Entrada') }}</option>
        <option value="TRANSFER">{{ t('Transferência') }}</option>
        <option value="REFUND">{{ t('Reembolso') }}</option>
        <option value="DEBT_SETTLEMENT">{{ t('Acerto Dívida') }}</option>
      </select>

      <div class="flex gap-2">
        <button
          type="button"
          class="flex-1 rounded-lg bg-inkbtn text-inkbtn-ink px-3 py-2 text-sm font-medium hover:bg-inkbtn-hover"
          @click="triggerApply"
        >
{{ t('Filtrar') }} </button>
        <button
          type="button"
          class="rounded-lg border border-line-strong px-3 py-2 text-sm text-ink-2 hover:bg-surface-2"
          @click="triggerReset"
        >
{{ t('Limpar') }} </button>
      </div>
    </div>

    <details>
      <summary class="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-ink">{{ t('Mais filtros') }}</summary>
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
      <select
        v-model="props.filters.personId"
        :aria-label="t('Filtrar por perfil')"
        class="min-h-[44px] rounded-lg border border-line-strong px-3 py-1.5 text-sm bg-surface focus:border-primary"
        @change="triggerApply"
      >
        <option value="">{{ t('Todos os perfis') }}</option>
        <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
      </select>

      <select
        v-model="props.filters.tagId"
        :aria-label="t('Filtrar por tag')"
        class="min-h-[44px] rounded-lg border border-line-strong px-3 py-1.5 text-sm bg-surface focus:border-primary"
        @change="triggerApply"
      >
        <option value="">{{ t('Todas as tags') }}</option>
        <option v-for="t in tags" :key="t.id" :value="t.id">#{{ t.name }}</option>
      </select>

      <select v-model="props.filters.year" :aria-label="t('Filtrar por ano')"
        class="min-h-[44px] rounded-lg border border-line-strong px-3 py-1.5 text-sm bg-surface" @change="onYearChange">
        <option value="">{{ t('Todos os anos') }}</option>
        <option v-for="year in years" :key="year" :value="year">{{ year }}</option>
      </select>
      <div class="flex items-center gap-2">
        <span class="text-xs text-muted shrink-0">{{ t('De:') }}</span>
        <input
          v-model="props.filters.startDate"
          type="date"
          :aria-label="t('Data inicial')"
          class="flex-1 min-h-11 rounded-lg border border-line-strong px-2.5 py-1 text-xs focus:border-primary"
          @change="onDateChange"
        />
      </div>

      <div class="flex items-center gap-2">
        <span class="text-xs text-muted shrink-0">{{ t('Até:') }}</span>
        <input
          v-model="props.filters.endDate"
          type="date"
          :aria-label="t('Data final')"
          class="flex-1 min-h-11 rounded-lg border border-line-strong px-2.5 py-1 text-xs focus:border-primary"
          @change="onDateChange"
        />
      </div>
    </div>

    <div class="flex items-center pt-1">
      <label class="inline-flex items-center gap-2 text-xs font-semibold text-ink-2 cursor-pointer min-h-11">
        <input
          v-model="props.filters.uncategorized"
          type="checkbox"
          class="rounded border-line-strong text-positive focus:ring-focus"
          @change="triggerApply"
        />
{{ t('Apenas sem categoria') }} </label>
    </div>
    </details>
    <p v-if="dateError" role="alert" class="text-sm font-medium text-negative">{{ dateError }}</p>
    <p v-else-if="props.filters.year" class="text-xs text-muted">{{ t('Filtro por ano {0} ativo (datas limpas). Escolher datas limpa o ano.', [props.filters.year]) }}</p>
  </div>
</template>