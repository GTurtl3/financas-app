<script setup>
// Tabela uniforme: columns [{key,label,align}], rows, slot cell-<key>.
// Ordenação/paginação ficam no pai (useSortable/useListControls).
defineProps({
  columns: { type: Array, required: true },
  rows: { type: Array, default: () => [] },
  rowKey: { type: Function, default: (row) => row.id },
  caption: { type: String, default: '' }
});
</script>
<template>
  <div class="overflow-x-auto rounded-xl border border-line">
    <table class="data-table">
      <caption v-if="caption" class="sr-only">{{ caption }}</caption>
      <thead><tr>
        <th v-for="column in columns" :key="column.key" scope="col"
          :class="column.align === 'right' ? 'text-right' : column.align === 'center' ? 'text-center' : 'text-left'">
          <slot :name="`head-${column.key}`" :column="column">{{ column.label }}</slot>
        </th>
      </tr></thead>
      <tbody>
        <tr v-for="row in rows" :key="rowKey(row)">
          <td v-for="column in columns" :key="column.key"
            :class="column.align === 'right' ? 'text-right' : column.align === 'center' ? 'text-center' : 'text-left'">
            <slot :name="`cell-${column.key}`" :row="row">{{ row[column.key] }}</slot>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
