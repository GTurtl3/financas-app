// Imports
import { nextTick, onMounted, onUnmounted, ref, useId, watch } from 'vue';

// --- Variables ---
// Pilha de modais abertos: só o do topo trata Tab/Escape (modais aninhados,
// ex.: confirmação por PIN sobre um formulário).
const modalStack = [];
let scrollLockCount = 0;
let previousBodyOverflow = '';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[tabindex]:not([tabindex="-1"])'
].join(', ');

// --- Helper Methods ---
function lockScroll() {
  if (typeof document === 'undefined') return;
  if (scrollLockCount === 0) {
    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  scrollLockCount += 1;
}

function unlockScroll() {
  if (typeof document === 'undefined' || scrollLockCount === 0) return;
  scrollLockCount -= 1;
  if (scrollLockCount === 0) {
    document.body.style.overflow = previousBodyOverflow;
  }
}

function focusableElements(container) {
  if (!container) return [];
  return [...container.querySelectorAll(FOCUSABLE_SELECTOR)].filter((element) => (
    element.tabIndex >= 0
    && element.getAttribute('aria-hidden') !== 'true'
    && element.getClientRects().length > 0
  ));
}

// --- Main Logic ---
// Focus trap + foco inicial + retorno do foco + scroll-lock + Escape.
// Uso: const { dialogRef, titleId } = useModalFocus(() => props.open, () => emit('close'));
// No template: ref="dialogRef" tabindex="-1" :aria-labelledby="titleId" no
// elemento role="dialog", e :id="titleId" no título.
export function useModalFocus(isOpen, onClose, options = {}) {
  const dialogRef = ref(null);
  const titleId = `modal-title-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  let previouslyFocused = null;
  let active = false;

  function focusInitial() {
    const container = dialogRef.value;
    if (!container) return;
    const preferred = options.initialFocus
      ? container.querySelector(options.initialFocus)
      : container.querySelector('[data-autofocus]');
    // Formulários: primeiro campo; sem campos (ex.: ajuda), primeiro focável.
    const firstField = container.querySelector(
      'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])'
    );
    const target = preferred || firstField || focusableElements(container)[0] || container;
    target.focus({ preventScroll: true });
  }

  function handleKeydown(event) {
    if (!active || modalStack[modalStack.length - 1] !== handleKeydown) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;

    const container = dialogRef.value;
    if (!container) return;
    const focusable = focusableElements(container);
    event.preventDefault();
    if (focusable.length === 0) {
      container.focus({ preventScroll: true });
      return;
    }
    const currentIndex = focusable.indexOf(document.activeElement);
    let nextIndex;
    if (currentIndex === -1) {
      // Foco escapou do modal: traz de volta para a ponta certa.
      nextIndex = event.shiftKey ? focusable.length - 1 : 0;
    } else if (event.shiftKey) {
      nextIndex = (currentIndex - 1 + focusable.length) % focusable.length;
    } else {
      nextIndex = (currentIndex + 1) % focusable.length;
    }
    focusable[nextIndex].focus({ preventScroll: true });
  }

  async function activate() {
    if (active) return;
    active = true;
    previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    modalStack.push(handleKeydown);
    lockScroll();
    window.addEventListener('keydown', handleKeydown, true);
    await nextTick();
    if (active) focusInitial();
  }

  function deactivate({ restoreFocus = true } = {}) {
    if (!active) return;
    active = false;
    const index = modalStack.indexOf(handleKeydown);
    if (index !== -1) modalStack.splice(index, 1);
    window.removeEventListener('keydown', handleKeydown, true);
    unlockScroll();
    if (restoreFocus && previouslyFocused && document.contains(previouslyFocused)) {
      const target = previouslyFocused;
      // Depois de o modal sair do DOM, para o foco não cair no <body>.
      nextTick(() => {
        if (document.contains(target)) target.focus({ preventScroll: true });
      });
    }
    previouslyFocused = null;
  }

  watch(isOpen, (open) => {
    if (open) activate();
    else deactivate();
  });

  onMounted(() => {
    if (isOpen()) activate();
  });
  onUnmounted(() => deactivate());

  return { dialogRef, titleId };
}
