<script setup>
// Imports
import { nextTick, ref } from 'vue';
import { CircleHelp, X } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();

// Variables
const open = ref(false);
const closeButton = ref(null);
const openButton = ref(null);

// Helper Methods
async function show() {
  open.value = true;
  await nextTick();
  closeButton.value?.focus();
}
function hide() {
  open.value = false;
  openButton.value?.focus();
}
</script>

<template>
  <button
    ref="openButton"
    type="button"
    class="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg px-2 text-sm font-medium text-current hover:bg-surface-2"
    :aria-label="t('Ajuda e atalhos de teclado')"
    aria-haspopup="dialog"
    @click="show"
  >
    <CircleHelp class="h-5 w-5" aria-hidden="true" />
    <span class="hidden xl:inline">{{ t('Ajuda') }}</span>
    <kbd aria-hidden="true">?</kbd>
  </button>

  <div v-if="open" class="fixed inset-0 z-[70] flex items-end justify-center bg-overlay/60 p-3 sm:items-center" @click.self="hide">
    <section
      role="dialog"
      aria-modal="true"
      :aria-label="t('Ajuda e atalhos de teclado')"
      class="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-surface p-5 text-ink shadow-xl"
      @keydown.esc="hide"
    >
      <div class="flex items-start justify-between gap-4">
        <div>
          <h2 class="text-lg font-bold">{{ t('Ajuda e atalhos de teclado') }}</h2>
          <p class="mt-1 text-sm text-muted">{{ t('Os atalhos funcionam fora de campos de texto.') }}</p>
        </div>
        <button ref="closeButton" type="button" class="btn-icon" :aria-label="t('Fechar ajuda')" @click="hide">
          <X class="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <dl class="mt-4 space-y-3 text-sm">
        <div class="flex items-center justify-between gap-4"><dt>{{ t('Novo movimento') }}</dt><dd><kbd>Alt</kbd> + <kbd>N</kbd></dd></div>
        <div class="flex items-center justify-between gap-4"><dt>{{ t('Ir para uma secção') }}</dt><dd><kbd>Alt</kbd> + <kbd>1</kbd>…<kbd>9</kbd></dd></div>
        <div class="flex items-center justify-between gap-4"><dt>{{ t('Categoria em lote') }}</dt><dd><kbd>Alt</kbd> + <kbd>C</kbd></dd></div>
        <div class="flex items-center justify-between gap-4"><dt>{{ t('Tipo em lote') }}</dt><dd><kbd>Alt</kbd> + <kbd>T</kbd></dd></div>
        <div class="flex items-center justify-between gap-4"><dt>{{ t('Tag em lote') }}</dt><dd><kbd>Alt</kbd> + <kbd>G</kbd></dd></div>
        <div class="flex items-center justify-between gap-4"><dt>{{ t('Fechar janela ou limpar seleção') }}</dt><dd><kbd>Esc</kbd></dd></div>
      </dl>

      <div class="mt-5 rounded-xl bg-surface-2 p-3 text-sm text-ink-2">
        <p class="font-semibold text-ink">{{ t('Como organizar sem te perderes') }}</p>
        <ol class="mt-2 list-decimal space-y-1 pl-5">
          <li>{{ t('Primeiro resolve a quarentena.') }}</li>
          <li>{{ t('Depois filtra sem categoria e seleciona.') }}</li>
          <li>{{ t('Escolhe categoria, tipo ou tag e aplica em lote.') }}</li>
          <li>{{ t('Se errares, usa Desfazer lote.') }}</li>
        </ol>
      </div>
    </section>
  </div>
</template>
