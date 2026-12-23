// --- Normalização de descrições bancárias (PT) ---
// Objetivo: agrupar o mesmo comerciante/contraparte apesar de prefixos
// bancários (TRF/COMPRA/LEVANTAMENTO...), referências numéricas e locais.

const NOISE_WORDS = new Set([
  'TRF', 'TRANSFERENCIA', 'COMPRA', 'PAGAMENTO', 'PAG', 'MB', 'WAY', 'MBWAY',
  'DEBITO', 'CREDITO', 'CARTAO', 'POS', 'DD', 'REF', 'EUR', 'IMED', 'IMEDIATA',
  'PARA', 'DE', 'DO', 'DA', 'ATM', 'MULTIBANCO', 'LEVANTAMENTO', 'ANULACAO',
  'REEMBOLSO', 'DEPOSITO', 'JUROS', 'SEPA', 'INSTANT', 'INSTANTANEA'
]);

const LOCATION_WORDS = new Set([
  'LISBOA', 'PORTO', 'GAIA', 'BRAGA', 'COIMBRA', 'FARO', 'AVEIRO', 'VISEU',
  'LEIRIA', 'SETUBAL', 'EVORA', 'BEJA', 'GUARDA', 'CASTELO', 'BRANCO',
  'PORTALEGRE', 'SANTAREM', 'VIANA', 'CASTELO', 'REAL', 'BRAGANCA', 'ACORES',
  'MADEIRA', 'FUNCHAL', 'PONTA', 'DELGADA', 'PORTUGAL', 'PT'
]);

export function normalizeText(text) {
  return String(text || '').toUpperCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

export function descriptionKind(description) {
  const text = normalizeText(description);
  if (/^(LEVANTAMENTO|ATM|MULTIBANCO)\b/.test(text)) return 'CASH_WITHDRAWAL';
  if (/^(TRF|TRANSFERENCIA)\b/.test(text) || text.includes('MB WAY') || text.includes('MBWAY')) return 'TRANSFER_TEXT';
  if (/^COMPRA\b/.test(text)) return 'PURCHASE';
  if (/^(PAGAMENTO|PAG|DD|DEBITO)\b/.test(text)) return 'PAYMENT';
  return 'OTHER';
}

export function merchantKey(description) {
  const kind = descriptionKind(description);
  if (kind === 'CASH_WITHDRAWAL') return 'LEVANTAMENTO';
  const words = normalizeText(description).split(' ')
    .filter((w) => w.length >= 3 && !/\d/.test(w) && !NOISE_WORDS.has(w));
  const withoutLocation = words.filter((w) => !LOCATION_WORDS.has(w));
  const key = (withoutLocation.length ? withoutLocation : words).slice(0, 3).join(' ');
  if (key) return key;
  // Sem comerciante identificável: agrupar pelo tipo (ex.: todos os levantamentos).
  if (kind === 'CASH_WITHDRAWAL') return 'LEVANTAMENTO';
  if (kind === 'TRANSFER_TEXT') return 'TRANSFERENCIA';
  return '';
}

// Meio de pagamento extraído da descrição bancária. Nunca define natureza
// económica nem exclui dos totais (isso é tx_type/pares ligados).
export function extractPaymentMethod(description) {
  const text = normalizeText(description);
  if (/\b(MB WAY|MBWAY)\b/.test(text)) return 'mbway';
  if (/^(TRF|TRANSFERENCIA)\b/.test(text)) return 'transfer';
  if (/^(LEVANTAMENTO|ATM|MULTIBANCO)\b/.test(text)) return 'atm';
  if (/^(DD|DEBITO DIRETO)\b/.test(text) || text.includes('DEBITO DIRETO')) return 'direct_debit';
  if (/^COMPRA\b/.test(text) || /\b(CARTAO|POS|TPA)\b/.test(text)) return 'card';
  if (/^(COMISSAO|JUROS|IMPOSTO)\b/.test(text)) return 'fee';
  return 'other';
}

export function normalizedKey(description) {
  return merchantKey(description);
}
