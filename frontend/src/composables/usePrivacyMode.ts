// Privacidade real (não blur): com o modo ligado, os formatadores
// partilhados devolvem •••• e o valor/descrição não entra no DOM,
// tooltip, gráfico nem árvore de acessibilidade. Só guarda a
// preferência (1/0) neste dispositivo, nunca dados financeiros.
// Não bloqueia a sessão — isso é o PIN.
import { ref } from 'vue';

const STORAGE_KEY = 'financas-privacy-blur';
const privacyBlur = ref(false);
let initialized = false;

export const PRIVACY_MASK = '••••';

function apply() {
  if (typeof document === 'undefined') return;
  if (privacyBlur.value) document.documentElement.dataset.privacy = 'masked';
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

// Lê a ref: chamado durante o render, o toggle re-renderiza quem o usa.
export function isPrivacyMasked(): boolean {
  init();
  return privacyBlur.value;
}

// Descrições/nomes/contas/segredos mostrados uma vez: máscara fixa ou original.
export function maskSensitiveText(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  return isPrivacyMasked() ? PRIVACY_MASK : String(value);
}

export function usePrivacyMode() {
  init();
  return {
    privacyBlur,
    setPrivacyBlur,
    togglePrivacyBlur: () => setPrivacyBlur(!privacyBlur.value)
  };
}
