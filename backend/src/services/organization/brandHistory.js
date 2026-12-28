// Histórico por marca: generaliza entre lojas da mesma marca ("MARCA LOCAL-A"
// ensina "MARCA LOCAL-B"). Só para revisão (75): nunca auto-aplica. Abstém-se
// perante qualquer dúvida (ADR 007).
import { descriptionKind, isChannelKey, merchantKey } from '../../utils/merchant.js';

export const BRAND_CONFIDENCE = 0.75;
const MIN_SIBLINGS = 2;
const MIN_EXAMPLES = 3;
const MAX_CENTS = 50000;

// Primeira palavra que não identifica uma marca: tipo de negócio, topónimo
// composto, apelido/nome próprio comum ou agregador de pagamentos.
const NOT_A_BRAND = new Set(`
  ARMAZEM ASSOCIACAO BAZAR CAFE CAFETARIA CASA CENTRAL CENTRO CLINICA CLUBE
  COMERCIAL COMERCIO COMPRAS CONTACTLESS CONFEITARIA ESCOLA ESPACO ESTACAO
  FARMACIA FUNDACAO GRUPO HOTEL IRMAOS LOJA MERCADO MINI MINIMERCADO NOSSA
  NOVA NOVO OFICINA PADARIA PARQUE PASTELARIA POSTO PRACA QUINTA QUIOSQUE
  RESTAURANTE SANTA SANTO SERVICOS SNACK SOCIEDADE SUPER SUPERMERCADO TALHO
  VILA ALMEIDA ALVES ANA ANTONIO CARLOS CARVALHO COSTA FERNANDES FERREIRA
  GOMES JOAO JOSE LOPES LUIS MANUEL MARIA MARQUES MARTINS OLIVEIRA PEDRO
  PEREIRA PINTO RIBEIRO RODRIGUES SANTOS SILVA SOUSA
  APPLE GOOGLE KLARNA SQ STRIPE SUMUP ZETTLE
`.trim().split(/\s+/));

function brandOf(key) {
  const first = key.split(' ')[0];
  return first.length >= 4 && !NOT_A_BRAND.has(first) && !isChannelKey(first) ? first : null;
}

const isPurchase = (tx) => tx.amount < 0 && tx.type === 'EXPENSE'
  && !['TRANSFER_TEXT', 'CASH_WITHDRAWAL'].includes(descriptionKind(tx.description));

// Uma passagem sobre o histórico: marca -> categorias, chaves e exemplos.
export function buildBrandHistory(transactions) {
  const brands = new Map();
  for (const tx of transactions) {
    if (!tx.category_id || !isPurchase(tx)) continue;
    const key = tx.merchant_key ?? merchantKey(tx.description);
    const brand = brandOf(key);
    if (!brand) continue;
    if (!brands.has(brand)) brands.set(brand, { categories: new Set(), keys: new Set(), total: 0 });
    const entry = brands.get(brand);
    entry.categories.add(tx.category_id);
    entry.keys.add(key);
    entry.total += 1;
  }
  return brands;
}

export function brandCategory(brands, tx, key) {
  if (!isPurchase(tx) || Math.abs(tx.amount) >= MAX_CENTS) return null;
  const entry = brands.get(brandOf(key));
  if (!entry || entry.categories.size !== 1
    || entry.keys.size < MIN_SIBLINGS || entry.total < MIN_EXAMPLES) return null;
  return [...entry.categories][0];
}
