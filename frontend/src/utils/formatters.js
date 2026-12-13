// Variables
const TYPE_LABELS = {
  EXPENSE: { label: 'Despesa', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' },
  INCOME: { label: 'Receita', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  TRANSFER: { label: 'Transferência', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' },
  REFUND: { label: 'Reembolso', badgeClass: 'bg-sky-50 text-sky-700 border-sky-200' },
  DEBT_SETTLEMENT: { label: 'Acerto Dívida', badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200' }
};

// Main Logic
export function formatCents(cents) {
  const euros = (Number(cents) || 0) / 100;
  return new Intl.NumberFormat('pt-PT', {
    style: 'currency',
    currency: 'EUR'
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
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function getCurrentYearMonth() {
  return new Date().toISOString().slice(0, 7);
}

export function getTransactionTypeMeta(type) {
  return TYPE_LABELS[type] || { label: type, badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' };
}