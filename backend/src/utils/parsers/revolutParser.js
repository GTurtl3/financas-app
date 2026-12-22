// Imports
import { createHttpError } from '../validation.js';
import {
  normalizeHeader,
  normalizeText,
  parseAmountToCents,
  parseFlexibleDate
} from '../numberAndDate.js';

// Variables
const IGNORED_STATES = ['PENDING', 'PENDENTE', 'FAILED', 'FALHADA', 'REVERTED', 'DECLINED'];

// Helper Methods
function findHeaderRowIndex(rows) {
  return rows.findIndex((row) => {
    const normalized = row.map(normalizeHeader);
    const hasDate = normalized.some((c) => c.includes('started date') || c.includes('data de inicio') || c.includes('completed date'));
    const hasDesc = normalized.some((c) => c.includes('description') || c.includes('descricao'));
    const hasAmount = normalized.some((c) => c === 'amount' || c === 'montante');
    return hasDate && hasDesc && hasAmount;
  });
}

function mapColumns(headerRow) {
  const norm = headerRow.map(normalizeHeader);
  return {
    typeIdx: norm.findIndex((c) => c === 'type' || c === 'tipo'),
    productIdx: norm.findIndex((c) => c === 'product' || c === 'produto'),
    startedIdx: norm.findIndex((c) => c.includes('started date') || c.includes('data de inicio')),
    completedIdx: norm.findIndex((c) => c.includes('completed date') || c.includes('data de conclusao')),
    descIdx: norm.findIndex((c) => c === 'description' || c === 'descricao'),
    amountIdx: norm.findIndex((c) => c === 'amount' || c === 'montante'),
    feeIdx: norm.findIndex((c) => c === 'fee' || c === 'comissao'),
    currencyIdx: norm.findIndex((c) => c === 'currency' || c === 'moeda'),
    stateIdx: norm.findIndex((c) => c === 'state' || c === 'estado'),
    balanceIdx: norm.findIndex((c) => c === 'balance' || c === 'saldo')
  };
}

function shouldSkipRow(row, colMap, accountCurrency = 'EUR') {
  if (colMap.stateIdx >= 0) {
    const state = normalizeText(row[colMap.stateIdx]).toUpperCase();
    if (IGNORED_STATES.includes(state)) return true;
  }

  if (colMap.currencyIdx >= 0) {
    const currency = normalizeText(row[colMap.currencyIdx]).toUpperCase();
    if (currency && currency !== accountCurrency) return true;
  }

  return false;
}

function isPocketOrVaultMovement(row, colMap, description) {
  const descLower = description.toLowerCase();
  const typeLower = colMap.typeIdx >= 0 ? normalizeText(row[colMap.typeIdx]).toLowerCase() : '';
  return (
    typeLower === 'topup' ||
    descLower.includes('pocket') ||
    descLower.includes('vault') ||
    descLower.includes('cofre') ||
    (typeLower === 'transfer' && (descLower.includes('poupanca') || descLower.includes('savings')))
  );
}

function parseDataRow(row, colMap, accountCurrency) {
  if (shouldSkipRow(row, colMap, accountCurrency)) {
    return { parsed: null, skipped: true };
  }

  const rawDate = (colMap.completedIdx >= 0 && row[colMap.completedIdx])
    ? row[colMap.completedIdx]
    : row[colMap.startedIdx];

  const date = parseFlexibleDate(rawDate);
  const description = normalizeText(row[colMap.descIdx]);
  const baseAmount = parseAmountToCents(row[colMap.amountIdx]);
  const fee = colMap.feeIdx >= 0 ? Math.abs(parseAmountToCents(row[colMap.feeIdx]) || 0) : 0;

  if (!date || !description || baseAmount === null) {
    return { parsed: null, skipped: false };
  }

  const netAmount = baseAmount - fee;
  if (netAmount === 0) {
    return { parsed: null, skipped: true };
  }

  const balance = colMap.balanceIdx >= 0 ? parseAmountToCents(row[colMap.balanceIdx]) : null;
  const timestamp = colMap.startedIdx >= 0 ? normalizeText(row[colMap.startedIdx]) : '';

  return {
    skipped: false,
    parsed: {
      date,
      description,
      amount: netAmount,
      balance,
      timestamp,
      suggestedTypeOverride: isPocketOrVaultMovement(row, colMap, description) ? 'TRANSFER' : null,
      raw: Object.fromEntries(row.map((val, idx) => [`col_${idx}`, val]))
    }
  };
}

// Main Logic
export function parseRevolutRows(rows, accountCurrency = 'EUR') {
  const wantedCurrency = /^[A-Z]{3}$/.test(String(accountCurrency || '').toUpperCase())
    ? String(accountCurrency).toUpperCase() : 'EUR';
  const headerIndex = findHeaderRowIndex(rows);
  if (headerIndex === -1) {
    throw createHttpError(400, 'Cabeçalho da Revolut não encontrado no ficheiro.');
  }

  const colMap = mapColumns(rows[headerIndex]);
  const movements = [];
  let ignoredCount = 0;

  for (let i = headerIndex + 1; i < rows.length; i++) {
    if (!rows[i].some((cell) => normalizeText(cell) !== '')) continue;

    const { parsed, skipped } = parseDataRow(rows[i], colMap, wantedCurrency);
    if (parsed) {
      movements.push(parsed);
    } else if (skipped) {
      ignoredCount += 1;
    }
  }

  return { movements, ignoredCount };
}