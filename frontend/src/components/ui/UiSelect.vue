<script setup>
// Select com label/erro/hint acessíveis. Opções via prop `options`
// ([{value,label}]) ou slot <option>. O valor emitido preserva o tipo da
// opção (número continua número, como no v-model nativo). Expõe focus().
import { computed, ref, useId } from 'vue';
const props = defineProps({
  modelValue: { type: [String, Number], default: '' },
  label: { type: String, default: '' },
  labelClass: { type: String, default: '' },
  ariaLabel: { type: String, default: '' },
  id: { type: String, default: '' },
  name: { type: String, default: '' },
  options: { type: Array, default: () => [] },
  error: { type: String, default: '' },
  hint: { type: String, default: '' },
  required: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  inputClass: { type: String, default: '' }
});
const emit = defineEmits(['update:modelValue', 'change', 'blur', 'focus']);
const generatedId = useId();
const fieldId = computed(() => props.id || generatedId);
const describedBy = computed(() => props.error
  ? `${fieldId.value}-error`
  : props.hint ? `${fieldId.value}-hint` : undefined);
const selectRef = ref(null);
defineExpose({ focus: () => selectRef.value?.focus() });
function onChange(event) {
  const option = event.target.selectedOptions?.[0];
  const value = option && '_value' in option ? option._value : event.target.value;
  emit('update:modelValue', value);
  emit('change', value, event);
}
</script>
<template>
  <div>
    <label v-if="label" class="label" :class="labelClass" :for="fieldId">{{ label }}<span v-if="required" aria-hidden="true"> *</span></label>
    <select ref="selectRef" :id="fieldId" class="input" :class="[error ? 'input-error' : '', inputClass]"
      :name="name || undefined" :value="modelValue" :disabled="disabled" :required="required" :aria-required="required || undefined"
      :aria-label="!label && ariaLabel ? ariaLabel : undefined"
      :aria-invalid="error ? 'true' : undefined" :aria-describedby="describedBy"
      @change="onChange" @blur="emit('blur', $event)" @focus="emit('focus', $event)">
      <slot />
      <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
    </select>
    <p v-if="error" :id="`${fieldId}-error`" class="mt-1 text-sm text-negative" role="alert">{{ error }}</p>
    <p v-else-if="hint" :id="`${fieldId}-hint`" class="mt-1 text-sm text-muted">{{ hint }}</p>
  </div>
</template>
