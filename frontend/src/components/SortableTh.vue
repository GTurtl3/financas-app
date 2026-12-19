<script setup>
// Cabeçalho de tabela ordenável: <th> com aria-sort na coluna ativa e
// botão (teclado incluído) que emite `sort` com a chave da coluna.
// Uso com useSortable: :active-key="sortKey" :direction="sortDir" @sort="toggleSort"
import { computed } from 'vue';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-vue-next';
import { useI18n } from '../i18n/index.js';

const { t } = useI18n();

const props = defineProps({
  label: { type: String, required: true },
  column: { type: String, required: true },
  activeKey: { type: String, default: '' },
  direction: { type: String, default: 'asc' },
  align: { type: String, default: 'left' } // 'left' | 'right' | 'center'
});
const emit = defineEmits(['sort']);

const isActive = computed(() => props.activeKey === props.column);
const ariaSort = computed(() => {
  if (!isActive.value) return undefined;
  return props.direction === 'asc' ? 'ascending' : 'descending';
});
const alignClass = computed(() => (
  props.align === 'right' ? 'text-right' : props.align === 'center' ? 'text-center' : 'text-left'
));
const buttonClass = computed(() => [
  'inline-flex items-center gap-1 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus rounded-sm',
  props.align === 'right' ? 'justify-end' : props.align === 'center' ? 'justify-center' : ''
]);
</script>

<template>
  <th scope="col" :class="alignClass" :aria-sort="ariaSort">
    <button
      type="button"
      :class="buttonClass"
      :aria-label="t('Ordenar por {0}', [label])"
      @click="emit('sort', column)"
    >
      <span>{{ label }}</span>
      <ArrowUp v-if="isActive && direction === 'asc'" class="w-3.5 h-3.5 shrink-0 text-positive" aria-hidden="true" />
      <ArrowDown v-else-if="isActive && direction === 'desc'" class="w-3.5 h-3.5 shrink-0 text-positive" aria-hidden="true" />
      <ArrowUpDown v-else class="w-3.5 h-3.5 shrink-0 text-muted" aria-hidden="true" />
    </button>
  </th>
</template>
