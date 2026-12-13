// Imports
import { createHttpError } from '../validation.js';
import {
  normalizeHeader,
  normalizeText,
  parseAmountToCents,
  parseFlexibleDate
} from '../numberAndDate.js';

// Helper Methods
function findHeaderRowIndex(rows) {
  return rows.findIndex((row) => {
    const normalized = row.map(normalizeHeader);
    const hasDate = normalized.some((cell) => cell.includes('data operacao') || cell.includes('data mov'));
    const hasDesc = normalized.some((cell) => cell.includes('descricao'));
    const hasAmount = normalized.some((cell) => cell.includes('montante') || cell.includes('valor'));
    return hasDate && hasDesc && hasAmount;
  });
}

function mapColumns(headerRow) {
  const normalized = headerRow.map(normalizeHeader);
  return {
    dateIndex: normalized.findIndex((c) => c.includes('data operacao') || c.includes('data mov')),
    descriptionIndex: normalized.findIndex((c) => c.includes('descricao')),
    amountIndex: normalized.findIndex((c) => c.includes('montante') || c === 'valor'),
    balanceIndex: normalized.findIndex((c) => c.includes('saldo'))
  };
}

function parseDataRow(row, colMap) {
  const date = parseFlexibleDate(row[colMap.dateIndex]);
  const description = normalizeText(row[colMap.descriptionIndex]);
  const amount = parseAmountToCents(row[colMap.amountIndex]);
  const balance = colMap.balanceIndex >= 0 ? parseAmountToCents(row[colMap.balanceIndex]) : null;

  if (!date || !description || amount === null || amount === 0) {
    return null;
  }

  return {
    date,
    description,
    amount,
    balance,
    timestamp: '',
    raw: {
      date: row[colMap.dateIndex],
      description: row[colMap.descriptionIndex],
      amount: row[colMap.amountIndex],
      balance: colMap.balanceIndex >= 0 ? row[colMap.balanceIndex] : null
    }
  };
}

// Main Logic
export function parseSantanderRows(rows) {
  const headerIndex = findHeaderRowIndex(rows);
  if (headerIndex === -1) {
    throw createHttpError(400, 'Cabeçalho do Santander não encontrado no ficheiro.');
  }

  const colMap = mapColumns(rows[headerIndex]);
  const movements = [];
  let ignoredCount = 0;

  for (let i = headerIndex + 1; i < rows.length; i++) {
    const parsed = parseDataRow(rows[i], colMap);
    if (parsed) {
      movements.push(parsed);
    } else if (rows[i].some((cell) => normalizeText(cell) !== '')) {
      ignoredCount += 1;
    }
  }

  return { movements, ignoredCount };
}