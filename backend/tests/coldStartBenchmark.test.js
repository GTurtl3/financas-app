// Benchmark cold-start: BD nova, zero regras/histórico. Dataset
// sintético PT realista (comerciantes comuns + locais desconhecidos).
// Capital/transferências próprias fora do denominador. Meta David:
// >=75% automatização (auto >=92) em movimentos e em €, sem baixar
// limiares: multipropósito (75) conta como assistida, não automática.
import test from 'node:test';
import assert from 'node:assert/strict';
const { matchPortugueseEntitySpec } = await import('../src/services/automationService.js');

// [descrição, semanticKey esperada|null, €, repetições/mês típico]
const ROWS = [
  ['COMPRA CONTINENTE MODELO GAIA', 'GROCERIES', 64, 4],
  ['COMPRA PINGO DOCE', 'GROCERIES', 42, 4],
  ['COMPRA LIDL', 'GROCERIES', 38, 3],
  ['COMPRA MERCADONA', 'GROCERIES', 55, 2],
  ['COMPRA ALDI', 'GROCERIES', 31, 2],
  ['COMPRA MINI PRECO', 'GROCERIES', 18, 3],
  ['COMPRA TALHO CENTRAL', 'GROCERIES', 22, 2],
  ['COMPRA PADARIA RIBEIRO', 'GROCERIES', 6, 6],
  ['COMPRA MCDONALDS', 'RESTAURANTS', 11, 2],
  ['COMPRA BURGER KING', 'RESTAURANTS', 12, 1],
  ['COMPRA UBER EATS', 'RESTAURANTS', 19, 2],
  ['COMPRA GLOVO', 'RESTAURANTS', 17, 1],
  ['COMPRA RESTAURANTE MARISQUEIRA', 'RESTAURANTS', 46, 1],
  ['COMPRA CAFE CENTRAL', 'RESTAURANTS', 4, 6],
  ['DEBITO DIRETO MEO', 'TELECOM', 39, 1],
  ['DEBITO DIRETO NOS', 'TELECOM', 34, 1],
  ['COMPRA NETFLIX', 'TELECOM', 13, 1],
  ['COMPRA SPOTIFY', 'TELECOM', 7, 1],
  ['COMPRA GALP ENERGIA COMBUSTIVEL', 'TRANSPORT', 48, 2],
  ['COMPRA BP', 'TRANSPORT', 45, 1],
  ['PAG VIA VERDE', 'TRANSPORT', 16, 1],
  ['COMPRA ANDANTE', 'TRANSPORT', 30, 1],
  ['COMPRA UBER TRIP', 'TRANSPORT', 9, 2],
  ['COMPRA BOLT', 'TRANSPORT', 8, 2],
  ['DEBITO DIRETO EDP COMERCIAL', 'HOUSING', 58, 1],
  ['DEBITO DIRETO AGUAS DO PORTO', 'HOUSING', 24, 1],
  ['TRF RENDA CASA', 'HOUSING', 650, 1],
  ['DEBITO DIRETO SEGURO AUTOMOVEL', 'HOUSING', 36, 1],
  ['COMPRA FARMACIA SAUDE', 'HEALTH', 21, 2],
  ['COMPRA WELLS', 'HEALTH', 14, 1],
  ['DEBITO DIRETO GINASIO SOLINCA', 'HEALTH', 39, 1],
  ['COMPRA CLINICA CUF', 'HEALTH', 35, 1],
  ['COMPRA ZARA', 'SHOPPING', 49, 1],
  ['COMPRA WORTEN', 'SHOPPING', 89, 1],
  ['COMPRA FNAC', 'SHOPPING', 29, 1],
  ['COMPRA AMAZON EU', 'SHOPPING', 34, 2],
  ['COMPRA IKEA', 'SHOPPING', 76, 1],
  ['COMPRA DECATHLON', 'SHOPPING', 44, 1],
  ['DEBITO DIRETO AT AUTORIDADE TRIBUTARIA', 'TAXES', 96, 1],
  ['PAG IUC', 'TAXES', 120, 0.1],
  ['COMISSAO MANUTENCAO DE CONTA', 'BANK_FEES', 6, 1],
  ['IMP SELO', 'BANK_FEES', 2, 2],
  ['COMPRA RYANAIR', 'TRAVEL', 88, 0.3],
  ['COMPRA BOOKING COM', 'TRAVEL', 140, 0.3],
  ['COMPRA VETERINARIO ANIMALIA', 'PETS', 42, 0.5],
  ['TRF PROPINAS UNIVERSIDADE', 'EDUCATION', 210, 0.3],
  ['COMPRA STEAM', 'LEISURE_TRAVEL', 24, 1],
  ['COMPRA NOS CINEMAS', 'LEISURE_TRAVEL', 16, 1],
  // Locais/desconhecidos: honestamente sem sugestão no cold-start.
  ['COMPRA LOJA DO BAIRRO LDA', null, 27, 2],
  ['COMPRA COMERCIO LOCAL XYZ', null, 19, 2],
  ['PAG SERVICOS TECNICOS LDA', null, 80, 1],
  ['COMPRA QUIOSQUE CENTRAL', null, 9, 3],
  ['COMPRA OFICINA DO ZE', 'TRANSPORT', 120, 0.3]
];
// Fora do denominador (não são despesa real): capital/transferências.
const EXCLUDED = [
  ['FORMALIZACAO CAPITAL', 171424], ['EMI CHQ BANC', 90000],
  ['TRF MBWAY MARIA SILVA', 50], ['TRF REVOLUT TOPUP', 200]
];

test('cold-start >=75% automatização (movimentos e €), precisão total', () => {
  let total = 0, totalEur = 0, auto = 0, autoEur = 0, assisted = 0, wrong = 0;
  for (const [desc, expected, eur, reps] of ROWS) {
    total += reps; totalEur += eur * reps;
    const spec = matchPortugueseEntitySpec(desc);
    if (spec && expected && spec.semanticKey !== expected) wrong += reps;
    if (spec && spec.confidence >= 92 && spec.semanticKey === expected) {
      auto += reps; autoEur += eur * reps;
    } else if (spec && spec.semanticKey === expected) assisted += reps;
  }
  const pct = (a, b) => Math.round((a / b) * 1000) / 10;
  console.log(`cold-start: auto ${pct(auto, total)}% mov, ${pct(autoEur, totalEur)}% €, `
    + `assistida ${pct(assisted, total)}%, erradas ${wrong}, excluídos ${EXCLUDED.length} grupos capital/TRF`);
  assert.equal(wrong, 0);
  assert.ok(auto / total >= 0.75, `movimentos ${pct(auto, total)}% < 75%`);
  assert.ok(autoEur / totalEur >= 0.75, `€ ${pct(autoEur, totalEur)}% < 75%`);
});
