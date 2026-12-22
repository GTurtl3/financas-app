// Imports
import crypto from 'node:crypto';
import XLSX from '@e965/xlsx';

// Helper Methods
function pad2(num) {
  return String(num).padStart(2, '0');
}

function cleanNumericString(raw) {
  let text = String(raw).replace(/eur|€/gi, '').replace(/\s+/g, '').trim();
  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');

  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      text = text.replace(/\./g, '').replace(',', '.');
    } else {
      text = text.replace(/,/g, '');
    }
  } else if (/^-?\d{1,3}([.,]\d{3})+$/.test(text)) {
    // "1.234" / "1,234" sem cêntimos é milhar, não decimal (erro x1000).
    text = text.replace(/[.,]/g, '');
  } else if (lastComma > -1) {
    text = text.replace(',', '.');
  }

  return text;
}

// Main Logic
export function normalizeText(text) {
  if (text === null || text === undefined) return '';
  return String(text)
    .replace(/[\x00-\x1F\x7F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeHeader(text) {
  return normalizeText(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function parseAmountToCents(rawValue) {
  if (rawValue === null || rawValue === undefined || rawValue === '') {
    return null;
  }

  if (typeof rawValue === 'number') {
    return Number.isFinite(rawValue) ? Math.round(rawValue * 100) : null;
  }

  const cleaned = cleanNumericString(rawValue);
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) {
    return null;
  }

  return Math.round(parsed * 100);
}

function realDateOrNull(year, month, day) {
  const y = Number(year); const m = Number(month); const d = Number(day);
  if (!Number.isInteger(y) || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

export function parseFlexibleDate(rawValue) {
  if (rawValue === null || rawValue === undefined || rawValue === '') {
    return null;
  }

  if (typeof rawValue === 'number') {
    const parsed = XLSX.SSF.parse_date_code(rawValue);
    if (!parsed) return null;
    return realDateOrNull(parsed.y, parsed.m, parsed.d);
  }

  if (rawValue instanceof Date && !Number.isNaN(rawValue.getTime())) {
    return `${rawValue.getUTCFullYear()}-${pad2(rawValue.getUTCMonth() + 1)}-${pad2(rawValue.getUTCDate())}`;
  }

  const text = normalizeText(rawValue);
  const dmyMatch = text.match(/^(\d{2})[-/](\d{2})[-/](\d{4})/);
  if (dmyMatch) {
    return realDateOrNull(dmyMatch[3], dmyMatch[2], dmyMatch[1]);
  }

  const ymdMatch = text.match(/^(\d{4})[-/](\d{2})[-/](\d{2})/);
  if (ymdMatch) {
    return realDateOrNull(ymdMatch[1], ymdMatch[2], ymdMatch[3]);
  }

  return null;
}

export function buildExternalHash({
  accountId,
  date,
  amount,
  description,
  balance = null,
  timestamp = '',
  occurrenceIndex = 1
}) {
  const payload = [
    accountId,
    date,
    amount,
    normalizeText(description).toLowerCase(),
    balance !== null && balance !== undefined ? balance : '',
    normalizeText(timestamp),
    occurrenceIndex
  ].join('|');

  return crypto.createHash('sha256').update(payload).digest('hex');
}