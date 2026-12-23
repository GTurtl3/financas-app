<script setup>
import { useId } from 'vue';
defineProps({
  modelValue: { type: [String, Number], default: '' },
  label: { type: String, default: '' },
  options: { type: Array, default: () => [] },
  error: { type: String, default: '' },
  disabled: { type: Boolean, default: false }
});
defineEmits(['update:modelValue']);
const id = useId();
</script>
<template>
  <div>
    <label v-if="label" class="label" :for="id">{{ label }}</label>
    <select :id="id" class="input" :class="error ? 'input-error' : ''" :value="modelValue" :disabled="disabled"
      :aria-invalid="error ? 'true' : undefined" @change="$emit('update:modelValue', $event.target.value)">
      <slot />
      <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
    </select>
    <p v-if="error" class="mt-1 text-sm text-negative" role="alert">{{ error }}</p>
  </div>
</template>
