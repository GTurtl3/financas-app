// --- Runtime config ---
// Web/PWA usa a mesma origem. Shells nativas (Tauri/Capacitor) servem a UI
// localmente e ligam ao backend do PC/servidor caseiro configurado pelo
// utilizador. Nunca aceita HTTP público: só HTTPS ou loopback.
const API_BASE_KEY = 'financas.apiBase';
const SESSION_TOKEN_KEY = 'financas.sessionToken';

function storage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

export function isNativeShell() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.Capacitor?.isNativePlatform?.() || window.__TAURI_INTERNALS__ || window.__TAURI__);
}

export function normalizeApiBase(value) {
  const raw = String(value || '').trim().replace(/\/+$/, '');
  if (!raw) return '';
  let url;
  try { url = new URL(raw); } catch { return null; }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  return url.origin + (url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, ''));
}

export function getApiBase() {
  const configured = normalizeApiBase(import.meta.env?.VITE_API_BASE || '');
  if (configured) return configured;
  if (!isNativeShell()) return ''; // web: mesma origem, nunca localStorage
  return normalizeApiBase(storage()?.getItem(API_BASE_KEY) || '') || '';
}

export function setApiBase(value) {
  if (!isNativeShell()) return false;
  const normalized = normalizeApiBase(value);
  if (normalized === null) return false;
  if (normalized) storage()?.setItem(API_BASE_KEY, normalized);
  else storage()?.removeItem(API_BASE_KEY);
  return true;
}

export function apiUrl(path) {
  const clean = String(path || '').startsWith('/') ? path : `/${path}`;
  // API-first: a UI consome o contrato versionado; /api sem versão é só
  // alias retrocompatível no servidor para clientes antigos.
  const versioned = clean === '/v1' || clean.startsWith('/v1/') ? clean : `/v1${clean}`;
  return `${getApiBase()}/api${versioned}`;
}

export function getSessionToken() {
  return isNativeShell() ? storage()?.getItem(SESSION_TOKEN_KEY) || '' : '';
}

export function setSessionToken(token) {
  if (!isNativeShell()) return;
  if (token) storage()?.setItem(SESSION_TOKEN_KEY, token);
  else storage()?.removeItem(SESSION_TOKEN_KEY);
}

export function nativeHeaders() {
  if (!isNativeShell()) return {};
  const token = getSessionToken();
  return {
    'X-Financas-Client': 'native',
    ...(token ? { 'X-Session-Token': token } : {})
  };
}
