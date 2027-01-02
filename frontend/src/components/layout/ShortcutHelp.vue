<script setup>
// Imports
import { ref } from 'vue';
import { CircleHelp, X } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
import { useModalFocus } from '../../composables/useModalFocus.js';
const { t } = useI18n();

defineProps({ iconOnly: { type: Boolean, default: false } });
// Variables
const open = ref(false);
const { dialogRef, titleId } = useModalFocus(() => open.value, () => { open.value = false; });

// Helper Methods
function show() { open.value = true; }
function hide() { open.value = false; }
</script>

<template>
  <button
    type="button"
    class="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg px-2 text-sm font-medium text-current hover:bg-surface-2"
    :aria-label="t('Ajuda e atalhos de teclado')"
    :title="t('Ajuda e atalhos de teclado')"
    aria-haspopup="dialog"
    :aria-expanded="open"
    @click="show"
  >
    <CircleHelp class="h-5 w-5" aria-hidden="true" />
    <span v-if="!iconOnly" class="hidden xl:inline">{{ t('Ajuda') }}</span>
  </button>

  <!-- Teleport: no body o painel fica sempre no viewport, sem ser cortado
       por contentores com scroll/transform. -->
  <Teleport to="body">
  <div v-if="open" class="fixed inset-0 z-[70] flex items-end justify-center overflow-y-auto bg-overlay/60 p-3 sm:items-center" @click.self="hide">
    <section
      ref="dialogRef"
      tabindex="-1"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      class="modal-panel max-h-[calc(100dvh-1.5rem)] max-w-lg text-ink"
    >
      <div class="modal-header">
        <div>
          <h2 :id="titleId" class="text-lg font-bold">{{ t('Ajuda e atalhos de teclado') }}</h2>
          <p class="mt-1 text-sm text-muted">{{ t('Os atalhos funcionam fora de campos de texto.') }}</p>
        </div>
        <button type="button" class="btn-icon" :aria-label="t('Fechar ajuda')" @click="hide">
          <X class="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div class="modal-body">
      <dl class="space-y-3 text-sm">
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
      </div>
    </section>
  </div>
  </Teleport>
</template>
