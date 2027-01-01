// Privacy blur global: desfoca montantes/gráficos neste dispositivo.
// Só guarda a preferência (1/0), nunca dados financeiros.
import { ref } from 'vue';

const STORAGE_KEY = 'financas-privacy-blur';
const privacyBlur = ref(false);
let initialized = false;

function apply() {
  if (typeof document === 'undefined') return;
  if (privacyBlur.value) document.documentElement.dataset.privacy = 'blur';
  else delete document.documentElement.dataset.privacy;
}

function init() {
  if (initialized) return;
  initialized = true;
  try { privacyBlur.value = localStorage.getItem(STORAGE_KEY) === '1'; } catch { /* opcional */ }
  apply();
}

function setPrivacyBlur(value: boolean): void {
  init();
  privacyBlur.value = Boolean(value);
  try { localStorage.setItem(STORAGE_KEY, privacyBlur.value ? '1' : '0'); } catch { /* opcional */ }
  apply();
}

export function usePrivacyMode() {
  init();
  return {
    privacyBlur,
    setPrivacyBlur,
    togglePrivacyBlur: () => setPrivacyBlur(!privacyBlur.value)
  };
}
