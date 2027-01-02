<script setup>
// Host global de confirmação (design system): renderiza o pedido atual
// de services/confirmDialog.js. Montado uma vez em App.vue, acima de
// qualquer outro modal (z-60). Acessibilidade: role=alertdialog com
// aria-labelledby/describedby, focus trap + Escape=cancelar + retorno
// do foco via useModalFocus; em ações destrutivas o foco inicial é
// Cancelar, para Enter acidental nunca executar a ação. Clique no
// fundo cancela (no-op seguro).
import { computed, nextTick, onUnmounted, useId, watch } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { useModalFocus } from '../../composables/useModalFocus.js';
import { confirmState, dismissAllConfirms, resolveConfirm } from '../../services/confirmDialog.js';
import UiButton from './UiButton.vue';

const { t } = useI18n();
const current = computed(() => confirmState.current);
const messageId = `confirm-message-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
// Foco inicial: Cancelar no destrutivo, Confirmar no resto (como o
// Enter=OK do window.confirm). useModalFocus lê o seletor ao abrir.
const { dialogRef, titleId } = useModalFocus(
  () => Boolean(current.value),
  () => resolveConfirm(false),
  { initialFocus: '[data-confirm-autofocus]' }
);
// Pedido seguinte da fila substitui o atual sem fechar o modal: o
// watch de abertura não dispara, por isso repõe o foco inicial aqui
// (senão um 2.º destrutivo herdava o foco em Confirmar).
watch(current, (next, previous) => {
  if (!next || !previous) return;
  nextTick(() => dialogRef.value
    ?.querySelector('[data-confirm-autofocus]')?.focus({ preventScroll: true }));
});
onUnmounted(dismissAllConfirms);
</script>
<template>
  <div v-if="current" class="modal-overlay z-[60]" @click.self="resolveConfirm(false)">
    <div ref="dialogRef" tabindex="-1" role="alertdialog" aria-modal="true"
      :aria-labelledby="titleId" :aria-describedby="messageId"
      class="modal-panel max-w-md">
      <div class="modal-header">
        <h2 :id="titleId" class="text-lg font-bold text-ink">
          {{ current.title || t('Confirmar') }}
        </h2>
      </div>
      <div class="modal-body">
        <p :id="messageId" class="text-sm text-ink">{{ current.message }}</p>
      </div>
      <div class="modal-footer">
        <UiButton variant="secondary"
          :data-confirm-autofocus="current.danger || undefined"
          @click="resolveConfirm(false)">
          {{ current.cancelLabel || t('Cancelar') }}
        </UiButton>
        <UiButton :variant="current.danger ? 'danger' : 'primary'"
          :data-confirm-autofocus="!current.danger || undefined"
          @click="resolveConfirm(true)">
          {{ current.confirmLabel || t('Confirmar') }}
        </UiButton>
      </div>
    </div>
  </div>
</template>
