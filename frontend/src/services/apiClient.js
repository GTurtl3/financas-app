import { t } from '../i18n/index.js';
import { ensureReauthenticated, errorCodeOf, pinNotSetError } from './reauthService.js';
import { apiUrl, nativeHeaders } from './runtimeConfig.js';

// Variables

// Helper Methods
export function newIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function buildHeaders(options = {}, json = false) {
  const headers = { ...(json ? { 'Content-Type': 'application/json' } : {}), ...nativeHeaders(), ...options.headers };
  // idempotencyKey: true gera um UUID por operação; uma string é usada tal
  // e qual. O retry após reauth reutiliza o mesmo init, logo a mesma chave.
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey === true
      ? newIdempotencyKey()
      : options.idempotencyKey;
  }
  return headers;
}

async function peekErrorCode(response) {
  if (response.status !== 403) return null;
  const data = await response.clone().json().catch(() => ({}));
  return errorCodeOf(data);
}

// Fetch com confirmação por PIN: em 403 REAUTH_REQUIRED pede o PIN
// (POST /auth/reauthenticate) e repete o mesmo pedido uma única vez,
// com o mesmo corpo e a mesma Idempotency-Key.
async function fetchWithTimeout(url, init) {
  const { timeoutMs = 15000, ...rest } = init;
  if (!timeoutMs && !rest.signal) return fetch(url, rest);
  const controller = new AbortController();
  let timedOut = false;
  const timer = timeoutMs ? setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs) : null;
  const onExternalAbort = () => controller.abort();
  if (rest.signal) {
    if (rest.signal.aborted) controller.abort();
    else rest.signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  try {
    return await fetch(url, { ...rest, signal: controller.signal });
  } catch (error) {
    if (error?.name === 'AbortError' && timedOut) {
      const timeoutError = new Error(t('O pedido demorou demasiado. Verifica se a app está a correr e tenta outra vez.'));
      timeoutError.code = 'TIMEOUT';
      throw timeoutError;
    }
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
    rest.signal?.removeEventListener?.('abort', onExternalAbort);
  }
}

export async function fetchWithReauth(url, init = {}) {
  init = { credentials: 'include', ...init, headers: { ...nativeHeaders(), ...(init.headers || {}) } };
  let response = await fetchWithTimeout(url, init);
  const code = await peekErrorCode(response);
  if (code === 'PIN_NOT_SET') throw pinNotSetError();
  if (code !== 'REAUTH_REQUIRED' || url.endsWith('/auth/reauthenticate')) return response;

  await ensureReauthenticated();
  response = await fetchWithTimeout(url, init);
  if (await peekErrorCode(response) === 'PIN_NOT_SET') throw pinNotSetError();
  return response;
}

async function handleResponse(response) {
  if (response.status === 204) {
    return null;
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = errorCodeOf(data);
    // Sessão bloqueada por inatividade: o App mostra logo o ecrã do PIN
    // em vez de deixar o erro perdido dentro da página atual.
    if (code === 'SESSION_LOCKED' && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('financas:session-locked'));
    }
    if (code === 'PIN_NOT_SET') throw pinNotSetError();
    const message = code === 'REAUTH_REQUIRED'
      ? t('É necessário confirmar com PIN para concluir esta operação.')
      : (data.error ? t(data.error) : null) || t('Erro HTTP {0}', [response.status]);
    const error = new Error(message);
    error.code = code;
    error.status = response.status;
    throw error;
  }

  return data;
}

function buildQueryString(params = {}) {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== null && value !== undefined && value !== '') {
      searchParams.append(key, String(value));
    }
  });
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
}

function notifyOrganizeUpdated() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('organize-updated'));
}

function jsonRequest(method, path, body, options) {
  return fetchWithReauth(apiUrl(path), {
    method,
    timeoutMs: options?.timeoutMs ?? 60000,
    headers: buildHeaders(options, true),
    signal: options?.signal,
    body: JSON.stringify(body)
  }).then(handleResponse).then((data) => { notifyOrganizeUpdated(); return data; });
}

// Main Logic
export const apiClient = {
  get(path, params, options) {
    return fetchWithReauth(apiUrl(`${path}${buildQueryString(params)}`), {
      timeoutMs: options?.timeoutMs,
      signal: options?.signal,
      headers: buildHeaders(options)
    }).then(handleResponse);
  },

  patch(path, body, options) {
    return jsonRequest('PATCH', path, body, options);
  },

  post(path, body, options) {
    return jsonRequest('POST', path, body, options);
  },

  put(path, body, options) {
    return jsonRequest('PUT', path, body, options);
  },

  delete(path, options) {
    return fetchWithReauth(apiUrl(path), {
      method: 'DELETE',
      timeoutMs: options?.timeoutMs,
      signal: options?.signal,
      headers: buildHeaders(options)
    }).then(handleResponse).then((data) => { notifyOrganizeUpdated(); return data; });
  },

  uploadFormData(path, formData, options) {
    return fetchWithReauth(apiUrl(path), {
      method: 'POST',
      timeoutMs: options?.timeoutMs ?? 600000,
      headers: buildHeaders(options),
      signal: options?.signal,
      body: formData
    }).then(handleResponse).then((data) => { notifyOrganizeUpdated(); return data; });
  }
};

// Download autenticado (reauth + token nativo) via blob: âncoras cruas
// falham em shell nativa cross-origin e com sessão bloqueada.
export async function downloadApiFile(path, filename) {
  const response = await fetchWithReauth(apiUrl(path), { method: 'GET' });
  if (!response.ok) await handleResponse(response);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
