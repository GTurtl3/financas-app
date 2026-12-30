// i18n leve próprio (sem dependências): a chave é o texto-fonte PT-PT.
// pt.js é o mapa identidade; en.js traduz as mesmas chaves (teste de
// paridade em backend/tests/i18nParity.test.js). Dados do utilizador
// (categorias, perfis, descrições) nunca passam por t().
//
// Lazy: só o dicionário do idioma ativo é carregado (import dinâmico →
// chunk separado por idioma). O outro só entra se o utilizador trocar.
// Até o dicionário chegar, t() devolve a própria chave (texto PT-PT),
// por isso nunca aparece uma chave crua ilegível.
import { computed, ref } from 'vue';

export const LOCALES = [
  { id: 'pt', label: 'Português (PT-PT)', intl: 'pt-PT' },
  { id: 'en', label: 'English', intl: 'en-GB' }
];

const STORAGE_KEY = 'financas-locale';
const loaders = {
  pt: async () => ({ default: {} }), // chave PT é o texto; pt.js fica fonte de paridade
  en: () => import('./en.js')
};
const cache = new Map();

function detectLocale() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'pt' || saved === 'en') return saved;
  } catch { /* localStorage indisponível */ }
  const nav = (typeof navigator !== 'undefined' && navigator.language) || '';
  if (nav.toLowerCase().startsWith('en')) return 'en';
  return 'pt'; // PT-PT por omissão
}

export const locale = ref(detectLocale());
const activeDictionary = ref(null);

export const intlLocale = computed(
  () => LOCALES.find((l) => l.id === locale.value)?.intl || 'pt-PT'
);

async function loadDictionary(id) {
  if (!cache.has(id)) {
    const mod = await loaders[id]();
    cache.set(id, mod.default);
  }
  return cache.get(id);
}

// Carrega o dicionário inicial; main.js espera por isto antes de montar
// a app para não haver flash de PT em modo EN.
export async function initI18n() {
  activeDictionary.value = await loadDictionary(locale.value);
  applyDocumentLocale();
}

function applyDocumentLocale() {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = intlLocale.value;
  document.title = t('Finanças Pessoais');
}

export async function setLocale(id) {
  if (id !== 'pt' && id !== 'en') return;
  const dictionary = await loadDictionary(id);
  // Troca idioma e dicionário juntos: a UI nunca fica a meio (EN com
  // dicionário PT ou vice-versa).
  locale.value = id;
  activeDictionary.value = dictionary;
  try { localStorage.setItem(STORAGE_KEY, id); } catch { /* ignore */ }
  applyDocumentLocale();
}

// t('Movimentos') / t('{0} movimentos em quarentena', [n])
export function t(key, params) {
  const dict = activeDictionary.value;
  let text = (dict && dict[key]) ?? key;
  if (params) {
    text = text.replace(/\{(\d+)\}/g, (m, i) => (Number(i) < params.length ? String(params[Number(i)]) : m));
  }
  return text;
}

export function useI18n() {
  return { t, locale, intlLocale, setLocale, LOCALES };
}
