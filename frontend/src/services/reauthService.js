// Imports
import { reactive } from 'vue';
import { t } from '../i18n/index.js';
import { apiUrl, nativeHeaders } from './runtimeConfig.js';

// --- Variables ---
// Estado do modal de confirmação por PIN (montado uma vez em App.vue).
// Pedidos concorrentes com 403 REAUTH_REQUIRED partilham a mesma confirmação.
export const reauthState = reactive({
  open: false,
  busy: false,
  errorMessage: ''
});

let pendingConfirmation = null;
let resolvePinAttempt = null;
let activeReauthAbort = null;
let cancelRequested = false;

// --- Helper Methods ---
// O backend devolve { error, code? }; aceita o código em qualquer dos campos.
export function errorCodeOf(data) {
  if (!data || typeof data !== 'object') return null;
  if (data.code) return data.code;
  if (data.error === 'REAUTH_REQUIRED' || data.error === 'PIN_NOT_SET') return data.error;
  return null;
}

export function pinNotSetError() {
  const error = new Error(t('Ainda não tens um PIN definido. Reabre a app pelo launcher ou define um PIN nas definições de segurança e tenta outra vez.'));
  error.code = 'PIN_NOT_SET';
  error.status = 403;
  return error;
}

function cancelledError() {
  const error = new Error(t('Confirmação cancelada. A operação não foi executada.'));
  error.code = 'REAUTH_CANCELLED';
  return error;
}

function waitForPinAttempt() {
  return new Promise((resolve) => { resolvePinAttempt = resolve; });
}

async function confirmWithPin() {
  reauthState.open = true;
  reauthState.busy = false;
  reauthState.errorMessage = '';
  cancelRequested = false;
  try {
    // PIN errado/não confirmado: mostra o erro no modal e pede outra vez.
    // O pedido original só é repetido uma vez, depois de confirmar.
    for (;;) {
      const pin = await waitForPinAttempt();
      if (pin === null) throw cancelledError();

      reauthState.busy = true;
      let response;
      // Timeout: sem isto um fetch pendurado prendia o modal (busy
      // desativava cancelar/Escape) para sempre.
      const controller = new AbortController();
      activeReauthAbort = controller;
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        response = await fetch(apiUrl('/auth/reauthenticate'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...nativeHeaders() },
          credentials: 'include',
          signal: controller.signal,
          body: JSON.stringify({ pin })
        });
      } catch {
        reauthState.busy = false;
        if (cancelRequested) throw cancelledError();
        reauthState.errorMessage = t('Não foi possível confirmar o PIN. Tenta outra vez.');
        continue;
      } finally {
        clearTimeout(timer);
        if (activeReauthAbort === controller) activeReauthAbort = null;
      }
      if (cancelRequested) { reauthState.busy = false; throw cancelledError(); }
      reauthState.busy = false;
      if (response.ok) return;

      const data = await response.json().catch(() => ({}));
      if (errorCodeOf(data) === 'PIN_NOT_SET') throw pinNotSetError();
      reauthState.errorMessage = (data.error && errorCodeOf(data) !== 'REAUTH_REQUIRED')
        ? t(data.error)
        : t('PIN incorreto.');
    }
  } finally {
    reauthState.open = false;
    reauthState.busy = false;
    reauthState.errorMessage = '';
    resolvePinAttempt = null;
  }
}

// --- Public API ---
// Pede o PIN no modal e devolve-o, sem reautenticar a sessão: para
// operações em que o PIN é exigido sempre, neste pedido (apagar a BD),
// e não vale a janela de 5 min de uma reautenticação anterior.
async function promptPinOnce(errorMessage) {
  reauthState.open = true;
  reauthState.busy = false;
  reauthState.errorMessage = errorMessage || '';
  cancelRequested = false;
  try {
    const pin = await waitForPinAttempt();
    if (pin === null) throw cancelledError();
    return pin;
  } finally {
    reauthState.open = false;
    reauthState.busy = false;
    reauthState.errorMessage = '';
    resolvePinAttempt = null;
  }
}

export function requestPin(errorMessage = '') {
  if (!pendingConfirmation) {
    pendingConfirmation = promptPinOnce(errorMessage).finally(() => { pendingConfirmation = null; });
  }
  return pendingConfirmation;
}

export function ensureReauthenticated() {
  if (!pendingConfirmation) {
    pendingConfirmation = confirmWithPin().finally(() => { pendingConfirmation = null; });
  }
  return pendingConfirmation;
}

export function submitReauthPin(pin) {
  if (reauthState.busy || !resolvePinAttempt) return;
  const resolve = resolvePinAttempt;
  resolvePinAttempt = null;
  resolve(pin);
}

export function cancelReauth() {
  // Cancelar também durante busy: aborta o fetch em curso.
  cancelRequested = true;
  activeReauthAbort?.abort();
  if (!resolvePinAttempt) return;
  const resolve = resolvePinAttempt;
  resolvePinAttempt = null;
  resolve(null);
}
