import { intlLocale } from '../i18n/index.js';
import { localYearMonth } from './localDate.js';

// Variables
const TYPE_LABELS = {
  EXPENSE: { label: 'Despesa', badgeClass: 'bg-negative-soft text-negative border-negative-line' },
  INCOME: { label: 'Receita', badgeClass: 'bg-positive-soft text-positive border-positive-line' },
  TRANSFER: { label: 'Transferência', badgeClass: 'bg-surface-2 text-ink-2 border-line' },
  REFUND: { label: 'Reembolso', badgeClass: 'bg-info-soft text-info-ink border-info-line' },
  DEBT_SETTLEMENT: { label: 'Acerto Dívida', badgeClass: 'bg-accent-soft text-accent border-accent-line' }
};

// Main Logic
export function formatCents(cents) {
  const euros = (Number(cents) || 0) / 100;
  return new Intl.NumberFormat(intlLocale.value, {
    style: 'currency',
    currency: 'EUR'
  }).format(euros);
}

// Com sinal explícito (+/−) para não depender só da cor.
export function formatSignedCents(cents) {
  const euros = (Number(cents) || 0) / 100;
  return new Intl.NumberFormat(intlLocale.value, {
    style: 'currency',
    currency: 'EUR',
    signDisplay: 'exceptZero'
  }).format(euros);
}

export function parseEurosToCents(rawValue) {
  if (rawValue === null || rawValue === undefined || rawValue === '') return null;
  const normalized = String(rawValue).replace(/\s+/g, '').replace(',', '.');
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  return Math.round(parsed * 100);
}

export function centsToEuroInput(cents) {
  return ((Number(cents) || 0) / 100).toFixed(2);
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
  return TYPE_LABELS[type] || { label: type, badgeClass: 'bg-surface-2 text-ink-2 border-line' };
}
export function formatCompactCount(value) {
  const n = Number(value) || 0;
  if (Math.abs(n) < 1000) return String(n);
  return new Intl.NumberFormat(intlLocale.value, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}
