import { intlLocale, t } from '../i18n/index.js';
import { localYearMonth } from './localDate.js';
import { isPrivacyMasked, PRIVACY_MASK } from '../composables/usePrivacyMode.ts';

export { maskSensitiveText } from '../composables/usePrivacyMode.ts';

// Variables
const TYPE_LABELS = {
  EXPENSE: { label: 'Despesa', badgeClass: 'bg-negative-soft text-negative border-negative-line' },
  INCOME: { label: 'Entrada', badgeClass: 'bg-positive-soft text-positive border-positive-line' },
  TRANSFER: { label: 'Transferência', badgeClass: 'bg-surface-2 text-ink-2 border-line' },
  REFUND: { label: 'Reembolso', badgeClass: 'bg-info-soft text-info-ink border-info-line' },
  DEBT_SETTLEMENT: { label: 'Acerto Dívida', badgeClass: 'bg-accent-soft text-accent border-accent-line' }
};

// --- Parsing locale-aware ---
// PT-PT: milhares com '.' ou espaço, decimal com ',' ("1.234,56", "1 234,56",
// "1.234" = 1234 €). EN: milhares com ',', decimal com '.' ("1,234.56").
// Formas sem ambiguidade são aceites nos dois idiomas ("12,34", "12.34");
// notação científica/hexadecimal e agrupamentos inválidos são rejeitados
// (null), nunca convertidos em silêncio para outro valor.
function validGroups(parts) {
  return parts.length > 1
    && /^[0-9]{1,3}$/.test(parts[0])
    && parts.slice(1).every((part) => /^[0-9]{3}$/.test(part));
}

// Devolve { sign, integerDigits, fractionDigits } ou null.
function splitDecimal(rawValue) {
  if (rawValue === null || rawValue === undefined) return null;
  if (typeof rawValue === 'number') {
    if (!Number.isFinite(rawValue)) return null;
    const text = String(Math.abs(rawValue));
    if (/[eE]/.test(text)) return null;
    const [integerDigits, fractionDigits = ''] = text.split('.');
    return { sign: rawValue < 0 ? -1 : 1, integerDigits, fractionDigits };
  }
  let text = String(rawValue).trim().replace(/€/g, '').trim();
  if (!text) return null;
  let sign = 1;
  if (text.startsWith('+') || text.startsWith('-')) {
    sign = text.startsWith('-') ? -1 : 1;
    text = text.slice(1).trim();
  }
  // Só dígitos e separadores: rejeita 1e3, 0x10, Infinity, frações, etc.
  if (!/^[0-9][0-9\s.,]*$/.test(text) && !/^[.,][0-9]+$/.test(text)) return null;

  const hasDot = text.includes('.');
  const hasComma = text.includes(',');
  let integerPart = text;
  let fractionDigits = '';

  if (hasDot && hasComma) {
    // O último separador é o decimal; o outro agrupa milhares.
    const decimalSep = text.lastIndexOf(',') > text.lastIndexOf('.') ? ',' : '.';
    const thousandsSep = decimalSep === ',' ? '.' : ',';
    const cut = text.lastIndexOf(decimalSep);
    integerPart = text.slice(0, cut);
    fractionDigits = text.slice(cut + 1);
    if (!/^[0-9]+$/.test(fractionDigits)) return null;
    const groups = integerPart.split(thousandsSep);
    if (groups.length > 1 && !validGroups(groups.map((g) => g.replace(/[\s\u00a0\u202f]/g, '')))) return null;
    integerPart = groups.join('');
  } else if (hasComma) {
    const parts = text.split(',');
    if (parts.length === 2) {
      [integerPart, fractionDigits] = parts;
      if (!/^[0-9]+$/.test(fractionDigits)) return null;
    } else if (validGroups(parts)) {
      integerPart = parts.join(''); // 1,234,567 (milhares EN)
    } else return null;
  } else if (hasDot) {
    const parts = text.split('.');
    const isEnglish = intlLocale.value.startsWith('en');
    if (parts.length > 2) {
      if (!validGroups(parts)) return null;
      integerPart = parts.join(''); // 1.234.567 (milhares PT)
    } else if (!isEnglish && validGroups(parts)) {
      integerPart = parts.join(''); // 1.234 = 1234 € em PT-PT
    } else {
      [integerPart, fractionDigits] = parts;
      if (!/^[0-9]+$/.test(fractionDigits)) return null;
    }
  }

  // Espaços só como separador de milhares com agrupamento válido.
  if (/[\s\u00a0\u202f]/.test(integerPart)) {
    const groups = integerPart.split(/[\s\u00a0\u202f]+/).filter(Boolean);
    if (!validGroups(groups)) return null;
    integerPart = groups.join('');
  }
  if (integerPart === '') integerPart = '0';
  if (!/^[0-9]+$/.test(integerPart)) return null;
  return { sign, integerDigits: integerPart, fractionDigits };
}

export function parseEurosToCents(rawValue) {
  const parts = splitDecimal(rawValue);
  if (!parts) return null;
  // Aritmética em string: sem erros de vírgula flutuante; >2 casas arredonda.
  const fraction = `${parts.fractionDigits}00`;
  let cents = BigInt(parts.integerDigits) * 100n + BigInt(fraction.slice(0, 2));
  if (fraction[2] >= '5') cents += 1n;
  const value = parts.sign * Number(cents);
  return Number.isSafeInteger(value) ? value : null;
}

// Número decimal genérico (taxas, percentagens) com as mesmas regras.
export function parseLocaleDecimal(rawValue) {
  const parts = splitDecimal(rawValue);
  if (!parts) return null;
  const value = parts.sign * Number(`${parts.integerDigits}.${parts.fractionDigits || '0'}`);
  return Number.isFinite(value) ? value : null;
}

// Main Logic
// Privacidade ligada: máscara fixa na fonte partilhada — o montante não
// chega ao DOM/tooltip/aria. Campos editáveis (centsToEuroInput) ficam
// de fora: mascarar o valor em edição partiria o formulário.
export function formatCents(cents) {
  if (isPrivacyMasked()) return PRIVACY_MASK;
  const euros = (Number(cents) || 0) / 100;
  return new Intl.NumberFormat(intlLocale.value, {
    style: 'currency',
    currency: 'EUR'
  }).format(euros);
}

// Com sinal explícito (+/−) para não depender só da cor.
export function formatSignedCents(cents) {
  if (isPrivacyMasked()) return PRIVACY_MASK;
  const euros = (Number(cents) || 0) / 100;
  return new Intl.NumberFormat(intlLocale.value, {
    style: 'currency',
    currency: 'EUR',
    signDisplay: 'exceptZero'
  }).format(euros);
}

// Euros (float de gráfico/tooltip) com a mesma máscara de privacidade.
export function formatEuros(euros) {
  if (isPrivacyMasked()) return PRIVACY_MASK;
  return new Intl.NumberFormat(intlLocale.value, {
    style: 'currency',
    currency: 'EUR'
  }).format(Number(euros) || 0);
}

// Valor para input monetário no formato do idioma ativo (PT: "1 234,56",
// EN: "1,234.56") — coerente com o placeholder e com parseEurosToCents.
export function centsToEuroInput(cents) {
  return new Intl.NumberFormat(intlLocale.value, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format((Number(cents) || 0) / 100);
}

export function formatDatePt(isoDate) {
  if (!isoDate) return '-';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  return new Intl.DateTimeFormat(intlLocale.value).format(date);
}

export const formatDate = formatDatePt;

export function getCurrentYearMonth() {
  return localYearMonth();
}

export function getTransactionTypeMeta(type) {
  const meta = TYPE_LABELS[type];
  if (!meta) return { label: type, badgeClass: 'bg-surface-2 text-ink-2 border-line' };
  return { label: t(meta.label), badgeClass: meta.badgeClass };
}
export function formatCompactCount(value) {
  const n = Number(value) || 0;
  if (Math.abs(n) < 1000) return String(n);
  return new Intl.NumberFormat(intlLocale.value, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}

// Número com locale (nunca toFixed cru com ponto em PT-PT).
export function formatLocaleNumber(value, maximumFractionDigits = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '-';
  return new Intl.NumberFormat(intlLocale.value, { maximumFractionDigits }).format(n);
}
