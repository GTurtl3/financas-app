<script setup>
// Menu de ações secundárias: uma primária visível por ecrã, resto aqui.
// --- Imports ---
import { onMounted, onUnmounted, ref } from 'vue';
import { MoreHorizontal } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
defineProps({ label: { type: String, default: 'Mais ações' } });
const menuRef = ref(null);
function close() { if (menuRef.value) menuRef.value.open = false; }
function onClick(event) { if (menuRef.value?.open && !menuRef.value.contains(event.target)) close(); }
function onKey(event) {
  if (event.key === 'Escape' && menuRef.value?.open) {
    close();
    menuRef.value.querySelector('summary')?.focus();
  }
}
onMounted(() => { document.addEventListener('click', onClick); document.addEventListener('keydown', onKey); });
onUnmounted(() => { document.removeEventListener('click', onClick); document.removeEventListener('keydown', onKey); });
defineExpose({ close });
</script>

<template>
  <details ref="menuRef" class="relative">
    <summary class="flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3.5 py-2 text-sm font-medium text-ink hover:bg-surface-2">
      <MoreHorizontal class="h-4 w-4" aria-hidden="true" />{{ t(label) }}
    </summary>
    <div class="absolute right-0 z-30 mt-2 flex w-72 max-w-[calc(100vw-2rem)] flex-col gap-2 rounded-xl border border-line bg-surface p-2 shadow-lg" @click="close">
      <slot />
    </div>
  </details>
</template>
