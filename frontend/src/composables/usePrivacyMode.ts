// Privacidade real (não blur): com o modo ligado, os formatadores
// partilhados devolvem •••• e o valor/descrição não entra no DOM,
// tooltip, gráfico nem árvore de acessibilidade. Só guarda a
// preferência (1/0) neste dispositivo, nunca dados financeiros.
// Não bloqueia a sessão — isso é o PIN.
import { ref } from 'vue';

const STORAGE_KEY = 'financas-privacy-masked';
const LEGACY_STORAGE_KEY = 'financas-privacy-blur'; // leitura retrocompatível
const privacyMasked = ref(false);
let initialized = false;

export const PRIVACY_MASK = '••••';

function apply() {
  if (typeof document === 'undefined') return;
  if (privacyMasked.value) document.documentElement.dataset.privacy = 'masked';
  else delete document.documentElement.dataset.privacy;
}

function init() {
  if (initialized) return;
  initialized = true;
  try { privacyMasked.value = (localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY)) === '1'; } catch { /* opcional */ }
  apply();
}

function setPrivacyMasked(value: boolean): void {
  init();
  privacyMasked.value = Boolean(value);
  try { localStorage.setItem(STORAGE_KEY, privacyMasked.value ? '1' : '0'); localStorage.removeItem(LEGACY_STORAGE_KEY); } catch { /* opcional */ }
  apply();
}

// Lê a ref: chamado durante o render, o toggle re-renderiza quem o usa.
export function isPrivacyMasked(): boolean {
  init();
  return privacyMasked.value;
}

// Descrições/nomes/contas/segredos mostrados uma vez: máscara fixa ou original.
export function maskSensitiveText(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  return isPrivacyMasked() ? PRIVACY_MASK : String(value);
}

export function usePrivacyMode() {
  init();
  return {
    privacyMasked,
    setPrivacyMasked,
    togglePrivacyMasked: () => setPrivacyMasked(!privacyMasked.value)
  };
}
