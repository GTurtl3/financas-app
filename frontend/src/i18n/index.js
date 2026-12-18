// i18n leve próprio (sem dependências): a chave é o texto-fonte PT-PT.
// pt.js é o mapa identidade; en.js traduz as mesmas chaves (teste de
// paridade em backend/tests/i18n-parity.test.js). Dados do utilizador
// (categorias, perfis, descrições) nunca passam por t().
import { computed, ref } from 'vue';
import pt from './pt.js';
import en from './en.js';

export const LOCALES = [
  { id: 'pt', label: 'Português (PT-PT)', intl: 'pt-PT' },
  { id: 'en', label: 'English', intl: 'en-GB' }
];

const STORAGE_KEY = 'financas-locale';
const dictionaries = { pt, en };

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

export const intlLocale = computed(
  () => LOCALES.find((l) => l.id === locale.value)?.intl || 'pt-PT'
);

export function setLocale(id) {
  if (id !== 'pt' && id !== 'en') return;
  locale.value = id;
  try { localStorage.setItem(STORAGE_KEY, id); } catch { /* ignore */ }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = intlLocale.value;
    document.title = t('Finanças Pessoais');
  }
}

// t('Movimentos') / t('{0} movimentos em quarentena', [n])
export function t(key, params) {
  const dict = dictionaries[locale.value] || pt;
  let text = dict[key] ?? pt[key] ?? key;
  if (params) {
    params.forEach((value, i) => {
      text = text.replaceAll(`{${i}}`, String(value));
    });
  }
  return text;
}

export function useI18n() {
  return { t, locale, intlLocale, setLocale, LOCALES };
}
