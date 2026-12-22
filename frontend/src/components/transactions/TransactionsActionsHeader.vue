<script setup>
// Cabeçalho de Movimentos: título, ajuda e ações (menu Organizar + novo).
// Extraído de TransactionsView sem mudar comportamento.
// --- Imports ---
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { Plus, ArrowLeftRight, Wand2, Layers, Sparkles } from 'lucide-vue-next';
import { onMounted, onUnmounted, ref } from 'vue';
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
      <details class="mt-2 max-w-2xl rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink-2">
        <summary class="min-h-11 cursor-pointer py-2 font-semibold text-ink">{{ t('Como organizar estes movimentos?') }}</summary>
        <ol class="list-decimal space-y-1 pb-2 pl-5">
          <li>{{ t('Filtra, por exemplo, só sem categoria.') }}</li>
          <li>{{ t('Seleciona a página ou todos os filtrados.') }}</li>
          <li>{{ t('Na barra de lote, escolhe categoria, tipo ou tag e aplica.') }}</li>
        </ol>
      </details>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <details ref="menuRef" class="relative">
        <summary class="flex min-h-11 cursor-pointer list-none items-center rounded-lg border border-line-strong bg-surface px-3.5 py-2 text-sm font-medium text-ink">{{ t('Organizar') }}</summary>
        <div class="absolute right-0 z-20 mt-2 flex w-64 flex-col gap-2 rounded-xl border border-line bg-surface p-2 shadow-lg">
      <button
        type="button"
        :disabled="autoOrganizing"
        class="inline-flex items-center gap-1.5 rounded-lg bg-inkbtn px-3.5 py-2 text-sm font-medium text-inkbtn-ink hover:bg-inkbtn-hover"
        @click="closeMenu(); emit('auto-organize')"
      >
        <Sparkles class="w-4 h-4 text-primary-bright" />
        {{ autoOrganizing ? t('A organizar...') : t('Auto-Organizar Tudo') }}
      </button>

      <button
        type="button"
        class="inline-flex items-center gap-1.5 rounded-lg border border-warning-line bg-warning-soft px-3.5 py-2 text-sm font-medium text-warning-ink hover:bg-warning-soft"
        @click="closeMenu(); emit('groups')"
      >
        <Layers class="w-4 h-4" />
{{ t('Categorizar por Grupos') }} </button>

      <button
        type="button"
        :disabled="autoLinking"
        class="inline-flex items-center gap-1.5 rounded-lg border border-accent-line bg-accent-soft px-3.5 py-2 text-sm font-medium text-accent hover:bg-accent-soft"
        @click="closeMenu(); emit('auto-link')"
      >
        <Wand2 class="w-4 h-4" />
        {{ autoLinking ? t('A procurar pares...') : t('Auto-ligar Transferências') }}
      </button>

      <button
        type="button"
        class="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3.5 py-2 text-sm font-medium text-ink-2 hover:bg-surface-2"
        @click="closeMenu(); emit('transfer')"
      >
        <ArrowLeftRight class="w-4 h-4" />
{{ t('Transferência Interna') }} </button>

        </div>
      </details>
      <button
        type="button"
        class="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover"
        @click="emit('create')"
      >
        <Plus class="w-4 h-4" />
{{ t('Novo Movimento') }} </button>
    </div>
  </div>
</template>
