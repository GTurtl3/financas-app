<script setup>
// Lista em lote uniforme e adaptável: toolbar + estados + linhas com
// checkbox. O pai fornece items, keyFn e o slot #item; seleção vive em
// useBatchSelection no pai (ou via v-model:selected aqui).
import UiBatchToolbar from './UiBatchToolbar.vue';
import UiEmptyState from './UiEmptyState.vue';
import UiLoadingState from './UiLoadingState.vue';
import UiErrorState from './UiErrorState.vue';
const props = defineProps({
  items: { type: Array, default: () => [] },
  keyFn: { type: Function, required: true },
  selected: { type: Object, required: true },
  thresholds: { type: Array, default: () => [] },
  busy: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
  emptyTitle: { type: String, default: '' },
  itemLabel: { type: Function, default: null }
});
const emit = defineEmits(['toggle', 'select-all', 'select-none', 'select-threshold', 'retry']);
</script>
<template>
  <div>
    <UiBatchToolbar :total="items.length" :selected-count="selected.size" :thresholds="thresholds" :busy="busy"
      @select-all="emit('select-all')" @select-none="emit('select-none')"
      @select-threshold="(value) => emit('select-threshold', value)">
      <slot name="actions" />
    </UiBatchToolbar>
    <UiLoadingState v-if="loading" />
    <UiErrorState v-else-if="error" class="mt-3" :message="error" @retry="emit('retry')" />
    <UiEmptyState v-else-if="items.length === 0 && emptyTitle" class="mt-3" :title="emptyTitle" />
    <ul v-else class="mt-3 space-y-3">
      <li v-for="item in items" :key="keyFn(item)" class="batch-row">
        <label class="flex min-h-11 items-start gap-3">
          <input type="checkbox" class="mt-1 h-5 w-5 shrink-0" :checked="selected.has(keyFn(item))"
            :aria-label="itemLabel ? itemLabel(item) : undefined" :disabled="busy"
            @change="emit('toggle', item, $event.target.checked)" />
          <span class="min-w-0 flex-1"><slot name="item" :item="item" /></span>
        </label>
        <slot name="row-actions" :item="item" />
      </li>
    </ul>
  </div>
</template>
