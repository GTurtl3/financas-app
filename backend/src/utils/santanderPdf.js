// Parser dedicado do extrato PDF Santander (Extrato Consolidado).
// Extração de texto via unpdf (pdf.js) dentro do worker de importação;
// a interpretação é pura e testável com texto sintético.
import { normalizeText } from './numberAndDate.js';
import { createHttpError } from './validation.js';

// --- Helpers ---
const AMOUNT = '-?\\d{1,3}(?:\\.\\d{3})*,\\d{2}';

export function parsePtAmount(text) {
  const clean = String(text).replace(/\./g, '').replace(',', '.');
  const value = Number(clean);
  return Number.isFinite(value) ? Math.round(value * 100) : null;
}

function maskTail(value, visible = 4) {
  const clean = String(value || '').replace(/[^A-Za-z0-9]/g, '');
  return clean ? `…${clean.slice(-visible)}` : null;
}

function yearFor(dayMonth, period) {
  const [day, month] = dayMonth.split('-').map(Number);
  if (!period) return null;
  // Período pode atravessar o ano (dez -> jan): mês >= mês inicial usa o
  // ano inicial, caso contrário o ano final.
  const year = month >= period.startMonth ? period.startYear : period.endYear;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function extractPeriod(clean) {
  const iso = clean.match(/PER[ÍI]ODO(?: DE)?\s*(\d{4})-(\d{2})-(\d{2})\s*A\s*(\d{4})-(\d{2})-(\d{2})/i);
  if (iso) return { start: `${iso[1]}-${iso[2]}-${iso[3]}`, end: `${iso[4]}-${iso[5]}-${iso[6]}`,
    startYear: +iso[1], startMonth: +iso[2], endYear: +iso[4], endMonth: +iso[5] };
  const pt = clean.match(/PER[ÍI]ODO(?: DE)?\s*(\d{2})[-\/.](\d{2})[-\/.](\d{4})\s*A\s*(\d{2})[-\/.](\d{2})[-\/.](\d{4})/i);
  if (pt) return { start: `${pt[3]}-${pt[2]}-${pt[1]}`, end: `${pt[6]}-${pt[5]}-${pt[4]}`,
    startYear: +pt[3], startMonth: +pt[2], endYear: +pt[6], endMonth: +pt[5] };
  return null;
}

// --- Public API ---
export function parseSantanderPdfText(text) {
  const clean = String(text || '').replace(/\r/g, '');
  if (!/SANTANDER/i.test(clean) || !/Detalhe de Movimentos/i.test(clean)) {
    throw createHttpError(422, 'PDF não reconhecido como extrato Santander. Exporta CSV/OFX do banco ou usa outro formato.');
  }

  const period = extractPeriod(clean);
  if (!period) {
    throw createHttpError(422, 'Não foi possível identificar o período (com ano) deste extrato Santander. Sem o ano, os movimentos não são importados para não ficarem com data errada.');
  }

  const iban = clean.match(/IBAN:\s*([A-Z]{2}\d{2}[\d ]{10,})/i)?.[1];
  const account = clean.match(/CONTA Nº\s*([\d.]+)/i)?.[1];
  const currency = clean.match(/Moeda:\s*([A-Z]{3})/)?.[1] || 'EUR';

  const initialMatch = clean.match(new RegExp(`Saldo Inicial\\s+(?:[A-Z]{3}\\s+)?(${AMOUNT})`));
  const initialBalance = initialMatch ? parsePtAmount(initialMatch[1]) : null;

  const movements = [];
  const linePattern = new RegExp(
    `^(\\d{2}-\\d{2})\\s+(\\d{2}-\\d{2})\\s+(.+?)\\s+(${AMOUNT})\\s+(${AMOUNT})\\s*$`, 'gm'
  );
  for (const match of clean.matchAll(linePattern)) {
    const date = yearFor(match[1], period);
    if (!date) continue;
    movements.push({
      date,
      description: normalizeText(match[3]),
      amount: parsePtAmount(match[4]),
      balance: parsePtAmount(match[5]),
      timestamp: '',
      raw: { source: 'santander-pdf', value_date: match[2] }
    });
  }

  // Saldo final: primeiro montante após o bloco de rótulos finais.
  let finalBalance = null;
  const finalIdx = clean.search(/Saldo Contabil[íi]stico Final/i);
  if (finalIdx >= 0) {
    const amounts = [...clean.slice(finalIdx).matchAll(new RegExp(AMOUNT, 'g'))];
    if (amounts.length > 0) finalBalance = parsePtAmount(amounts[0][0]);
  }
  if (finalBalance === null && movements.length > 0) {
    finalBalance = movements.at(-1).balance;
  }

  const sum = movements.reduce((total, m) => total + m.amount, 0);
  let chainOk = true;
  let running = initialBalance;
  for (const movement of movements) {
    if (running !== null && running + movement.amount !== movement.balance) chainOk = false;
    running = movement.balance;
  }
  const balanceValidation = {
    initial_balance: initialBalance,
    final_balance: finalBalance,
    movements_sum: sum,
    ok: initialBalance !== null && finalBalance !== null &&
      initialBalance + sum === finalBalance && chainOk
  };

  return {
    movements,
    ignoredCount: 0,
    statementBalance: finalBalance,
    balanceValidation,
    detectedAccount: {
      bank: 'Santander',
      parser_type: 'SANTANDER',
      currency,
      iban_masked: maskTail(iban),
      account_masked: maskTail(account),
      suggested_name: `Santander ${maskTail(account) || maskTail(iban) || ''}`.trim()
    },
    statementPeriod: { start: period.start, end: period.end },
    confidence: movements.length > 0 && balanceValidation.ok ? 0.98 : 0.6,
    warning: balanceValidation.ok ? null
      : 'Saldo inicial + movimentos não confere com o saldo final do PDF. Revê a pré-visualização antes de importar.'
  };
}

export async function analyzeSantanderPdf(buffer) {
  let text;
  try {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    if (pdf.numPages > 100) throw createHttpError(422, 'PDF com demasiadas páginas.');
    ({ text } = await extractText(pdf, { mergePages: true }));
  } catch (error) {
    if (error.status) throw error;
    throw createHttpError(422, 'Não foi possível ler o texto deste PDF (pode ser digitalizado/imagem). Exporta CSV/OFX do banco.');
  }
  const parsed = parseSantanderPdfText(text);
  return {
    format: 'pdf', encoding: null, delimiter: null, headers: [], headerRow: null,
    mapping: {}, assisted: false, ...parsed
  };
}
