<script setup>
// Input com label, erro e hint acessíveis (aria-describedby/aria-invalid).
import { useId } from 'vue';
defineProps({
  modelValue: { type: [String, Number], default: '' },
  label: { type: String, default: '' },
  type: { type: String, default: 'text' },
  error: { type: String, default: '' },
  hint: { type: String, default: '' },
  placeholder: { type: String, default: '' },
  disabled: { type: Boolean, default: false }
});
defineEmits(['update:modelValue']);
const id = useId();
</script>
<template>
  <div>
    <label v-if="label" class="label" :for="id">{{ label }}</label>
    <input :id="id" class="input" :class="error ? 'input-error' : ''" :type="type" :value="modelValue"
      :placeholder="placeholder" :disabled="disabled" :aria-invalid="error ? 'true' : undefined"
      :aria-describedby="error ? `${id}-error` : hint ? `${id}-hint` : undefined"
      @input="$emit('update:modelValue', $event.target.value)" />
    <p v-if="error" :id="`${id}-error`" class="mt-1 text-sm text-negative" role="alert">{{ error }}</p>
    <p v-else-if="hint" :id="`${id}-hint`" class="mt-1 text-sm text-muted">{{ hint }}</p>
  </div>
</template>
