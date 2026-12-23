<script setup>
// Cabeçalho de Movimentos: título, ajuda e ações (menu Organizar + novo).
// --- Imports ---
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { Plus, ArrowLeftRight, Wand2, Layers, Sparkles, Upload } from 'lucide-vue-next';
import { RouterLink } from 'vue-router';
import { onMounted, onUnmounted, ref } from 'vue';
import UiButton from '../ui/UiButton.vue';
const menuRef = ref(null);
function closeMenu() { if (menuRef.value) menuRef.value.open = false; }
function onDocumentClick(event) {
  if (menuRef.value?.open && !menuRef.value.contains(event.target)) closeMenu();
}
function onKeydown(event) {
  if (event.key === 'Escape' && menuRef.value?.open) {
    closeMenu();
    menuRef.value.querySelector('summary')?.focus();
  }
}
onMounted(() => {
  document.addEventListener('click', onDocumentClick);
  document.addEventListener('keydown', onKeydown);
});
onUnmounted(() => {
  document.removeEventListener('click', onDocumentClick);
  document.removeEventListener('keydown', onKeydown);
});

// --- Public API ---
defineProps({
  autoOrganizing: { type: Boolean, default: false },
  autoLinking: { type: Boolean, default: false }
});
const emit = defineEmits(['auto-organize', 'groups', 'auto-link', 'transfer', 'create']);
</script>

<template>
  <div class="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
    <div>
      <h1 class="text-2xl font-bold text-ink">{{ t('Movimentos') }}</h1>
      <p class="text-sm text-muted">{{ t('Consulta, categoriza e divide despesas ou transferências') }}</p>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <details ref="menuRef" class="relative">
        <summary class="flex min-h-11 cursor-pointer list-none items-center rounded-lg border border-line-strong bg-surface px-3.5 py-2 text-sm font-medium text-ink">{{ t('Organizar') }}</summary>
        <div class="absolute right-0 z-20 mt-2 flex w-64 flex-col gap-2 rounded-xl border border-line bg-surface p-2 shadow-lg">
          <UiButton variant="dark" class="justify-start font-medium" :disabled="autoOrganizing"
            :loading="autoOrganizing" @click="closeMenu(); emit('auto-organize')">
            <Sparkles class="w-4 h-4 text-primary-bright" aria-hidden="true" />
            {{ autoOrganizing ? t('A organizar...') : t('Auto-Organizar Tudo') }}
          </UiButton>
          <UiButton class="justify-start border-warning-line bg-warning-soft font-medium text-warning-ink hover:bg-warning-soft"
            @click="closeMenu(); emit('groups')">
            <Layers class="w-4 h-4" aria-hidden="true" />
            {{ t('Categorizar por Grupos') }}
          </UiButton>
          <UiButton class="justify-start border-accent-line bg-accent-soft font-medium text-accent hover:bg-accent-soft"
            :disabled="autoLinking" :loading="autoLinking" @click="closeMenu(); emit('auto-link')">
            <Wand2 class="w-4 h-4" aria-hidden="true" />
            {{ autoLinking ? t('A procurar pares...') : t('Auto-ligar Transferências') }}
          </UiButton>
          <UiButton class="justify-start font-medium" @click="closeMenu(); emit('transfer')">
            <ArrowLeftRight class="w-4 h-4" aria-hidden="true" />
            {{ t('Transferência Interna') }}
          </UiButton>
        </div>
      </details>
      <RouterLink to="/importar" class="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-primary bg-primary-soft px-3.5 py-2 text-sm font-semibold text-primary hover:bg-surface-2">
        <Upload class="w-4 h-4" aria-hidden="true" />
        {{ t('Importar extrato') }}
      </RouterLink>
      <UiButton variant="primary" class="font-medium" @click="emit('create')">
        <Plus class="w-4 h-4" aria-hidden="true" />
        {{ t('Novo Movimento') }}
      </UiButton>
    </div>
  </div>
</template>
