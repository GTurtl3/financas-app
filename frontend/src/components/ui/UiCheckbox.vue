<script setup>
// Checkbox com alvo ≥44px (o label envolve) e estado indeterminado.
// Texto no slot; sem texto, passar aria-label. v-model booleano.
import { ref, watchEffect } from 'vue';
const props = defineProps({
  modelValue: { type: Boolean, default: false },
  ariaLabel: { type: String, default: '' },
  title: { type: String, default: '' },
  indeterminate: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false }
});
const emit = defineEmits(['update:modelValue', 'change']);
const inputRef = ref(null);
watchEffect(() => { if (inputRef.value) inputRef.value.indeterminate = props.indeterminate; });
function onChange(event) {
  emit('update:modelValue', event.target.checked);
  emit('change', event.target.checked, event);
}
</script>
<template>
  <label class="inline-flex min-h-11 cursor-pointer items-center gap-2">
    <input ref="inputRef" type="checkbox" class="h-5 w-5 shrink-0 rounded border-line-strong"
      :checked="modelValue" :disabled="disabled" :title="title || undefined"
      :aria-label="ariaLabel || undefined" @change="onChange" />
    <slot />
  </label>
</template>
