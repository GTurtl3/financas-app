<script setup>
// Controlo segmentado (alternador de vista/modo): radiogroup com roving
// tabindex — Tab entra uma vez, ←/→/Home/End movem e selecionam.
// variant surface (selecionado claro) | ink (selecionado escuro) |
// primary (selecionado cor principal, com moldura).
import { ref } from 'vue';
const props = defineProps({
  modelValue: { type: [String, Number], default: '' },
  options: { type: Array, required: true },
  ariaLabel: { type: String, default: '' },
  variant: { type: String, default: 'surface' },
  disabled: { type: Boolean, default: false }
});
const emit = defineEmits(['update:modelValue', 'change']);
const buttonRefs = ref([]);
const WRAPPERS = {
  surface: 'inline-flex rounded-xl bg-surface-3 p-1',
  ink: 'inline-flex rounded-xl bg-surface-3 p-1',
  primary: 'inline-flex rounded-lg border border-line-strong bg-surface p-1'
};
function optionClass(option) {
  const selected = props.modelValue === option.value;
  if (props.variant === 'primary') {
    return ['min-h-11 rounded-md px-3 text-sm', selected ? 'bg-primary font-semibold text-primary-ink' : 'text-ink'];
  }
  const base = 'min-h-11 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors';
  if (!selected) return [base, 'text-ink-2 hover:text-ink'];
  return [base, props.variant === 'ink' ? 'bg-inkbtn text-inkbtn-ink shadow-sm' : 'bg-surface text-ink shadow-sm'];
}
function select(option, focus = false) {
  if (props.disabled || option.disabled) return;
  emit('update:modelValue', option.value);
  emit('change', option.value);
  if (focus) {
    const index = props.options.indexOf(option);
    buttonRefs.value[index]?.focus();
  }
}
function onKeydown(event) {
  const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'];
  if (!keys.includes(event.key)) return;
  event.preventDefault();
  const enabled = props.options.filter((option) => !option.disabled);
  if (!enabled.length) return;
  const current = enabled.findIndex((option) => option.value === props.modelValue);
  let next = current;
  if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = enabled.length - 1;
  else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (current + 1) % enabled.length;
  else next = (current - 1 + enabled.length) % enabled.length;
  select(enabled[next], true);
}
</script>
<template>
  <div :class="WRAPPERS[variant] || WRAPPERS.surface" role="radiogroup" :aria-label="ariaLabel || undefined"
    @keydown="onKeydown">
    <button v-for="(option, index) in options" :key="option.value" ref="buttonRefs" type="button" role="radio"
      :aria-checked="modelValue === option.value" :disabled="disabled || option.disabled"
      :tabindex="modelValue === option.value || (index === 0 && !options.some((o) => o.value === modelValue)) ? 0 : -1"
      :class="optionClass(option)"
      @click="select(option)">{{ option.label }}</button>
  </div>
</template>
