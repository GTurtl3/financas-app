// --- Normalização de descrições bancárias (PT) ---
// Objetivo: agrupar o mesmo comerciante/contraparte apesar de prefixos
// bancários (TRF/COMPRA/LEVANTAMENTO...), referências numéricas e locais.

const NOISE_WORDS = new Set([
  'TRF', 'TRANSFERENCIA', 'COMPRA', 'PAGAMENTO', 'PAG', 'MB', 'WAY', 'MBWAY',
  'DEBITO', 'CREDITO', 'CARTAO', 'POS', 'DD', 'REF', 'EUR', 'IMED', 'IMEDIATA',
  'PARA', 'DE', 'DO', 'DA', 'ATM', 'MULTIBANCO', 'LEVANTAMENTO', 'ANULACAO',
  'REEMBOLSO', 'DEPOSITO', 'JUROS', 'SEPA', 'INSTANT', 'INSTANTANEA',
  'ESTRANG', 'ESTRANGEIRO', 'DIRETO', 'COB', 'REC', 'SERV', 'ESTADO',
  'NUMERARIO', 'IMPOSTO', 'COMISSAO', 'COMISS', 'ENTIDADE', 'REFERENCIA',
  'ONLINE', 'COM', 'WWW', 'HTTP', 'HTTPS', 'TPA', 'MBW', 'DEP', 'LEV', 'CPR'
]);

// Canais de pagamento: não são categoria. Com sub-comerciante na
// descrição (PAYPAL *NETFLIX) o grupo é o comerciante; sem ele, o
// grupo fica o canal e nunca entra em lote automático.
const CHANNEL_WORDS = new Set(['PAYPAL', 'REVOLUT', 'CURVE', 'MOEY', 'WISE', 'BUNQ', 'CPR', 'N26', 'SKRILL', 'NETELLER', 'MONESE']);
const CHANNEL_SUFFIXES = new Set(['EUROPE', 'EUROPA', 'PAYMENTS', 'LTD', 'INC', 'SARL', 'GMBH']);
// Siglas curtas inequívocas que identificam entidade (BP, CP, BK...).
const LEGAL_FORM_WORDS = new Set(['LDA','UNIPESSOAL','SGPS','CRL','LTD','LIMITED','GMBH','SARL','INC','COMPANHIA']);
const KNOWN_SHORT_WORDS = new Set(['BP', 'CP', 'BK']);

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

// `normalized` opcional: quem já normalizou a descrição (motor de
// sugestões a 60k movimentos) não paga a normalização outra vez.
export function descriptionKind(description, normalized) {
  const text = normalized ?? normalizeText(description);
  if (/^(LEVANTAMENTO|ATM|MULTIBANCO)\b/.test(text)) return 'CASH_WITHDRAWAL';
  if (/^(TRF|TRANSFERENCIA)\b/.test(text) || text.includes('MB WAY') || text.includes('MBWAY')) return 'TRANSFER_TEXT';
  if (/^COMPRA\b/.test(text)) return 'PURCHASE';
  if (/^(PAGAMENTO|PAG|DD|DEBITO)\b/.test(text)) return 'PAYMENT';
  return 'OTHER';
}

// Token colado a dígitos guarda a parte alfabética: BK17333 -> BK,
// CONTINENTE123 -> CONTINENTE. Referências puras (5VN222) caem fora.
function cleanToken(word) {
  if (!/\d/.test(word)) return word;
  const leading = word.match(/^([A-Z]{2,})\d/);
  if (leading) return leading[1];
  const trailing = word.match(/\d([A-Z]{3,})$/);
  return trailing ? trailing[1] : '';
}

export function merchantKey(description) {
  // Normalização única: antes descriptionKind + merchantKey normalizavam
  // a mesma descrição duas vezes (×60k no motor de sugestões).
  const normalized = normalizeText(description);
  const kind = descriptionKind(description, normalized);
  if (kind === 'CASH_WITHDRAWAL') return 'LEVANTAMENTO';
  const words = normalized.split(' ').map(cleanToken)
    .filter((w) => (w.length >= 3 || KNOWN_SHORT_WORDS.has(w)) && !NOISE_WORDS.has(w) && !LEGAL_FORM_WORDS.has(w));
  const withoutLocation = words.filter((w) => !LOCATION_WORDS.has(w));
  let tokens = withoutLocation.length ? withoutLocation : words;
  // Canal com sub-comerciante em compra/pagamento: agrupa pelo
  // comerciante. Em transferência mantém o canal à frente (contraparte
  // não é categoria e nunca entra em lote automático).
  if (kind !== 'TRANSFER_TEXT'
    && tokens.some((w) => CHANNEL_WORDS.has(w))) {
    const sub = tokens.filter((w) => !CHANNEL_WORDS.has(w) && !CHANNEL_SUFFIXES.has(w));
    if (sub.length && !isGenericKeyword(sub.slice(0, 3).join(' '))) tokens = sub;
  }
  const key = tokens.slice(0, 3).join(' ');
  // Fail-closed: chave só com prefixo bancário genérico nunca identifica
  // entidade (BITO DIRETO/COMPRA ESTRANG/TRF MBWAY/COB REC não agrupam).
  if (key && !isGenericKeyword(key)) return key;
  return '';
}

// Grupo opaco decidível: prefixo bancário + entidade numérica repetida
// (ex.: cobrança recorrente/débito por entidade). Sem entidade numérica
// continua opaco genérico e nunca é decidido em grupo às cegas.
export function opaqueGroupKey(description) {
  if (merchantKey(description)) return null;
  const tokens = normalizeText(description).split(' ').filter(Boolean);
  const prefix = [];
  for (const token of tokens) {
    if (!/^[A-Z]+$/.test(token) || prefix.length >= 2) break;
    prefix.push(token);
  }
  const mb = normalizeText(description).match(/\bENT(?:IDADE)?\s*(\d{5})\b/);
  const entity = mb ? mb[1] : tokens.find((token) => /^\d{3,}$/.test(token));
  if (!prefix.length || !entity) return null;
  return `OPACO ${prefix.join(' ')} ${entity}`;
}

export function isChannelKey(entityKey) {
  const first = normalizeText(entityKey).split(' ')[0];
  return CHANNEL_WORDS.has(first);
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
  'NUMERARIO', 'ESTADO', 'DEP', 'LEV', 'CPR'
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
