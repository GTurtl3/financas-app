// --- Normalização de descrições bancárias (PT) ---
// Objetivo: agrupar o mesmo comerciante/contraparte apesar de prefixos
// bancários (TRF/COMPRA/LEVANTAMENTO...), referências numéricas e locais.

const NOISE_WORDS = new Set([
  'TRF', 'TRANSFERENCIA', 'COMPRA', 'PAGAMENTO', 'PAG', 'MB', 'WAY', 'MBWAY',
  'DEBITO', 'CREDITO', 'CARTAO', 'POS', 'DD', 'REF', 'EUR', 'IMED', 'IMEDIATA',
  'PARA', 'DE', 'DO', 'DA', 'ATM', 'MULTIBANCO', 'LEVANTAMENTO', 'ANULACAO',
  'REEMBOLSO', 'DEPOSITO', 'JUROS', 'SEPA', 'INSTANT', 'INSTANTANEA',
  'ESTRANG', 'ESTRANGEIRO', 'DIRETO', 'COB', 'REC', 'SERV', 'ESTADO',
  'NUMERARIO', 'IMPOSTO', 'COMISSAO', 'COMISS'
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
  // Fail-closed: chave só com prefixo bancário genérico nunca identifica
  // entidade (BITO DIRETO/COMPRA ESTRANG/TRF MBWAY/COB REC não agrupam).
  if (key && !isGenericKeyword(key)) return key;
  // Levantamento agrupa pelo tipo para triagem, mas nunca gera sugestão
  // de regra (isGenericKeyword cobre-o nas sugestões).
  if (kind === 'CASH_WITHDRAWAL') return 'LEVANTAMENTO';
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

// --- Extensões PR1: aliases, confiança 0-100 e descrição canónica ---

// Padrões que nunca identificam uma entidade sozinhos: rejeitados como alias.
const GENERIC_ALIAS_WORDS = new Set([
  ...NOISE_WORDS, 'COMPRA', 'PAGAMENTO', 'TRANSFERENCIA', 'LEVANTAMENTO',
  'DEPOSITO', 'COMISSAO', 'IMPOSTO', 'SALARIO', 'REEMBOLSO', 'ANULACAO',
  'CARTAO', 'CONTA', 'BANCO', 'ONLINE', 'LOJA', 'SERVICOS', 'GERAL',
  'ESTRANG', 'ESTRANGEIRO', 'DIRETO', 'COB', 'REC', 'SERV', 'BITO',
  'NUMERARIO', 'ESTADO'
]);

const GENERIC_KEYWORDS = new Set([
  'BITO DIRETO', 'DEBITO DIRETO', 'COB REC', 'TRF', 'TRF MBWAY', 'MBWAY',
  'COMPRA', 'COMPRA ESTRANG', 'PAG', 'PAG SERV', 'LEVANTAMENTO',
  'LEVANTAMENTO NUMERARIO', 'IMPOSTO', 'TRANSFERENCIA', 'PAGAMENTO',
  'DEBITO', 'CREDITO', 'SEM DESCRICAO'
]);

// Verdadeiro se a chave é só rótulo bancário genérico: proibida de gerar
// sugestão, alias ou regra.
export function isGenericKeyword(keyword) {
  const text = normalizeText(keyword);
  if (!text) return true;
  if (GENERIC_KEYWORDS.has(text)) return true;
  return text.split(' ').every((w) => GENERIC_ALIAS_WORDS.has(w) || /\d/.test(w));
}

export function isGenericAliasPattern(pattern) {
  const text = normalizeText(pattern);
  if (text.length < 3) return true;
  const words = text.split(' ').filter(Boolean);
  if (!words.length) return true;
  if (words.every((w) => GENERIC_ALIAS_WORDS.has(w) || /\d/.test(w))) return true;
  return false;
}

// Fronteira de confiança: sugestões internas são float 0..1, o persistido
// é sempre inteiro 0-100. Valores já em percentagem passam com clamp.
export function confidenceToPercent(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n <= 1) return Math.round(n * 100);
  return Math.min(100, Math.round(n));
}

const WALLET_TOPUP_WORDS = ['REVOLUT', 'MOEY', 'CURVE', 'WISE', 'N26', 'BUNQ', 'PAYPAL'];

// Descrição canónica determinística para o motor de correspondências.
// payment_method mantém o domínio existente (minúsculas, sem CHECK).
export function canonicalDescription(description) {
  const text = normalizeText(description);
  const ibanMatch = String(description || '').toUpperCase().replace(/[\s-]/g, '')
    .match(/PT\d{23}/);
  const isTopup = WALLET_TOPUP_WORDS.some((w) => text.split(' ').includes(w))
    && /^(COMPRA|TRF|TRANSFERENCIA|TOPUP|CARREGAMENTO)\b/.test(text);
  const mbEntity = text.match(/\bENT(?:IDADE)?\s*(\d{5})\b/);
  return {
    normalized_key: merchantKey(description),
    payment_method: isTopup ? 'topup' : extractPaymentMethod(description),
    kind: descriptionKind(description),
    is_wallet_topup: isTopup,
    is_foreign: /^COMPRA ESTRANG/.test(text),
    mb_entity: mbEntity ? mbEntity[1] : null,
    iban: ibanMatch ? ibanMatch[0] : null
  };
}
