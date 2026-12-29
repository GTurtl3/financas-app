<script setup>
// Input com label, erro e hint acessíveis (aria-describedby/aria-invalid).
// Sem label visível, passar aria-label. Emite update:modelValue e depois
// input/change (o pai lê já o valor novo). Expõe focus() para atalhos.
import { computed, ref, useId } from 'vue';
const props = defineProps({
  modelValue: { type: [String, Number], default: '' },
  label: { type: String, default: '' },
  labelClass: { type: String, default: '' },
  ariaLabel: { type: String, default: '' },
  id: { type: String, default: '' },
  name: { type: String, default: '' },
  type: { type: String, default: 'text' },
  error: { type: String, default: '' },
  hint: { type: String, default: '' },
  placeholder: { type: String, default: '' },
  autocomplete: { type: String, default: '' },
  inputmode: { type: String, default: '' },
  lang: { type: String, default: '' },
  min: { type: [String, Number], default: undefined },
  max: { type: [String, Number], default: undefined },
  step: { type: [String, Number], default: undefined },
  required: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  inputClass: { type: String, default: '' }
});
const emit = defineEmits(['update:modelValue', 'input', 'change', 'blur', 'focus']);
const generatedId = useId();
const fieldId = computed(() => props.id || generatedId);
const describedBy = computed(() => props.error
  ? `${fieldId.value}-error`
  : props.hint ? `${fieldId.value}-hint` : undefined);
const inputRef = ref(null);
defineExpose({ focus: () => inputRef.value?.focus() });
function onInput(event) {
  emit('update:modelValue', event.target.value);
  emit('input', event.target.value, event);
}
function onChange(event) {
  emit('update:modelValue', event.target.value);
  emit('change', event.target.value, event);
}
</script>
<template>
  <div>
    <label v-if="label" class="label" :class="labelClass" :for="fieldId">{{ label }}<span v-if="required" aria-hidden="true"> *</span></label>
    <input ref="inputRef" :id="fieldId" class="input" :class="[error ? 'input-error' : '', inputClass]" :type="type"
      :name="name || undefined" :value="modelValue" :placeholder="placeholder" :disabled="disabled"
      :required="required" :aria-required="required || undefined" :autocomplete="autocomplete || undefined" :inputmode="inputmode || undefined" :lang="lang || undefined"
      :min="min" :max="max" :step="step" :aria-label="!label && ariaLabel ? ariaLabel : undefined"
      :aria-invalid="error ? 'true' : undefined" :aria-describedby="describedBy"
      @input="onInput" @change="onChange" @blur="emit('blur', $event)" @focus="emit('focus', $event)" />
    <p v-if="error" :id="`${fieldId}-error`" class="mt-1 text-sm text-negative" role="alert">{{ error }}</p>
    <p v-else-if="hint" :id="`${fieldId}-hint`" class="mt-1 text-sm text-muted">{{ hint }}</p>
  </div>
</template>
