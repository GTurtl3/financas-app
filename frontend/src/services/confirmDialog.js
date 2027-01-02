// Confirmação modal do design system (substitui window.confirm):
// promise-based, utilizável de views/composables/services sem montar
// nada localmente — o host UiConfirmModal está montado uma vez em
// App.vue e renderiza o pedido atual. Pedidos concorrentes fazem fila
// (nunca se sobrepõem nem se perdem); cancelar/Escape resolve false
// (no-op para quem chama, como no window.confirm) e confirmar resolve
// true exatamente uma vez.
import { reactive } from 'vue';

// Estado partilhado com o host (UiConfirmModal). `current` é o pedido
// visível; os seguintes esperam na fila pela ordem de chamada.
export const confirmState = reactive({ current: null });
const queue = [];

function showNext() {
  confirmState.current = queue.shift() || null;
}

// confirmDialog(message, { danger, title, confirmLabel, cancelLabel })
// title/labels já traduzidos por quem chama; omissos usam os textos
// padrão do host (Confirmar/Cancelar via i18n).
export function confirmDialog(message, options = {}) {
  return new Promise((resolve) => {
    queue.push({
      message: String(message ?? ''),
      danger: Boolean(options.danger),
      title: options.title || '',
      confirmLabel: options.confirmLabel || '',
      cancelLabel: options.cancelLabel || '',
      resolve,
      settled: false
    });
    if (!confirmState.current) showNext();
  });
}

// Atalho destrutivo: botão de confirmação danger e foco inicial em
// Cancelar (Enter acidental nunca executa a ação destrutiva).
export function confirmDanger(message, options = {}) {
  return confirmDialog(message, { ...options, danger: true });
}

// Chamado pelo host (botões/Escape/clique fora). Resolve o pedido atual
// uma única vez e avança a fila.
export function resolveConfirm(value) {
  const current = confirmState.current;
  if (!current || current.settled) return;
  current.settled = true;
  confirmState.current = null;
  current.resolve(Boolean(value));
  showNext();
}

// Host desmontado (ex.: testes/logout): tudo o que espera cancela —
// cancelar é sempre o no-op seguro.
export function dismissAllConfirms() {
  const pending = [confirmState.current, ...queue].filter(Boolean);
  queue.length = 0;
  confirmState.current = null;
  for (const item of pending) {
    if (!item.settled) { item.settled = true; item.resolve(false); }
  }
}
