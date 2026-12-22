<script setup>
// Controlos de lista: pesquisar + ordenar + paginar (alvos ≥44px).
// Liga-se ao composable useListControls via v-model.
// option.label é a CHAVE i18n (PT), traduzida aqui para reagir à troca de idioma.
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Search } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';

const { t } = useI18n();

defineProps({
  query: { type: String, default: '' },
  sortValue: { type: String, default: '' },
  sortDir: { type: String, default: 'asc' },
  sortOptions: { type: Array, default: () => [] },
  page: { type: Number, default: 1 },
  totalPages: { type: Number, default: 1 },
  total: { type: Number, default: 0 },
  searchLabel: { type: String, default: '' }
});
const emit = defineEmits(['update:query', 'update:sortValue', 'toggle-sort-dir', 'update:page']);
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <label class="relative min-w-[180px] flex-1">
      <span class="sr-only">{{ searchLabel || t('Pesquisar') }}</span>
      <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
      <input
        :value="query"
        type="search"
        class="min-h-11 w-full rounded-lg border border-line-strong bg-surface py-2 pl-9 pr-3 text-sm text-ink"
        :placeholder="searchLabel || t('Pesquisar')"
        @input="emit('update:query', $event.target.value)"
      />
    </label>
    <label v-if="sortOptions.length" class="flex items-center gap-2 text-sm text-ink-2">
      <span>{{ t('Ordenar por') }}</span>
      <select
        :value="sortValue"
        class="min-h-11 rounded-lg border border-line-strong bg-surface px-2 py-2 text-sm text-ink"
        @change="emit('update:sortValue', $event.target.value)"
      >
        <option v-for="option in sortOptions" :key="option.value" :value="option.value">{{ t(option.label) }}</option>
      </select>
    </label>
    <button
      v-if="sortOptions.length"
      type="button"
      class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line-strong bg-surface text-ink-2 hover:bg-surface-2"
      :aria-label="sortDir === 'asc' ? t('Ordem crescente. Mudar para decrescente') : t('Ordem decrescente. Mudar para crescente')"
      :aria-pressed="sortDir === 'desc'"
      @click="emit('toggle-sort-dir')"
    >
      <ArrowUp v-if="sortDir === 'asc'" class="h-4 w-4" aria-hidden="true" />
      <ArrowDown v-else class="h-4 w-4" aria-hidden="true" />
    </button>
    <span class="text-sm text-muted" aria-live="polite">{{ t('{0} registos', [total]) }}</span>
    <div v-if="totalPages > 1" class="ml-auto flex items-center gap-1">
      <button
        type="button"
        class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line-strong bg-surface text-ink-2 hover:bg-surface-2"
        :disabled="page <= 1"
        :aria-label="t('Página anterior')"
        @click="emit('update:page', page - 1)"
      >
        <ChevronLeft class="h-4 w-4" aria-hidden="true" />
      </button>
      <span class="px-1 text-sm text-ink-2">{{ t('Página {0} de {1}', [page, totalPages]) }}</span>
      <button
        type="button"
        class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line-strong bg-surface text-ink-2 hover:bg-surface-2"
        :disabled="page >= totalPages"
        :aria-label="t('Página seguinte')"
        @click="emit('update:page', page + 1)"
      >
        <ChevronRight class="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>
