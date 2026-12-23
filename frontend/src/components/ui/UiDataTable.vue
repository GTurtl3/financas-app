<script setup>
// Tabela uniforme: columns [{key,label,align,headClass,cellClass}], rows,
// slot cell-<key> por célula. Slot head-<key> substitui o <th> inteiro
// (ex.: SortableTh com aria-sort). Slot #empty quando rows está vazio.
// plain: sem moldura/estilo data-table (tabelas de dados de gráficos).
// Ordenação/paginação ficam no pai (useSortable/useListControls).
defineProps({
  columns: { type: Array, required: true },
  rows: { type: Array, default: () => [] },
  rowKey: { type: Function, default: (row) => row.id },
  rowClass: { type: Function, default: null },
  caption: { type: String, default: '' },
  ariaLabel: { type: String, default: '' },
  plain: { type: Boolean, default: false },
  framed: { type: Boolean, default: true },
  headClass: { type: String, default: '' }
});
defineEmits(['row-click']);
const alignClass = (column) => column.align === 'right'
  ? 'text-right' : column.align === 'center' ? 'text-center' : 'text-left';
</script>
<template>
  <div :class="plain || !framed ? 'overflow-x-auto' : 'overflow-x-auto rounded-xl border border-line'">
    <table :class="plain ? 'w-full text-left text-sm' : 'data-table'" :aria-label="ariaLabel || undefined">
      <caption v-if="caption" class="sr-only">{{ caption }}</caption>
      <thead :class="headClass"><tr>
        <template v-for="column in columns" :key="column.key">
          <slot v-if="$slots[`head-${column.key}`]" :name="`head-${column.key}`" :column="column" />
          <th v-else scope="col" :class="[alignClass(column), column.headClass]">{{ column.label }}</th>
        </template>
      </tr></thead>
      <tbody>
        <tr v-if="rows.length === 0 && $slots.empty">
          <td :colspan="columns.length"><slot name="empty" /></td>
        </tr>
        <tr v-for="row in rows" :key="rowKey(row)" :class="rowClass ? rowClass(row) : undefined"
          @click="$emit('row-click', row, $event)">
          <td v-for="column in columns" :key="column.key" :class="[alignClass(column), column.cellClass]">
            <slot :name="`cell-${column.key}`" :row="row">{{ row[column.key] }}</slot>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
