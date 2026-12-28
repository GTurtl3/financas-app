// Benchmark sintético PT: generalizar o histórico entre lojas da mesma marca.
// Marcas inventadas (fora do léxico) para medir o mecanismo, não o dicionário.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fin-brand-')), 'financas.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const { computeAllSuggestions } = await import('../src/services/organization/suggestions.js');
const { merchantKey } = await import('../src/utils/merchant.js');
const { batchReview, runCalibratedAutomation } = await import('../src/services/calibratedAutomationService.js');

const FOOD = 'Alimentação e Supermercado';
const EAT = 'Restaurantes e Cafés';
const SHOP = 'Compras e Vestuário';
const CAR = 'Transportes';
const HEALTH = 'Saúde';

// Histórico confirmado: [descrição, categoria, repetições].
const HISTORY = [
  ...[['VELOSA', FOOD], ['TRIGAL', FOOD], ['BRASINHA', EAT], ['FORNALHA', EAT], ['MODARTE', SHOP],
    ['CALCADOSUL', SHOP], ['RODAVIVA', CAR], ['LUBRIMAX', CAR], ['OPTIVIDA', HEALTH], ['DENTALIS', HEALTH]]
    .flatMap(([brand, cat]) => [[`COMPRA ${brand} MATOSINHOS`, cat, 2], [`COMPRA ${brand} ALMADA`, cat, 2]]),
  // Só uma loja conhecida: tem de abster.
  ['COMPRA ZIMBRO AMADORA', SHOP, 5],
  // Marca com categorias em conflito: tem de abster.
  ['COMPRA GIRASSOL ALMADA', FOOD, 3], ['COMPRA GIRASSOL ODIVELAS', SHOP, 3],
  // Primeira palavra genérica / apelido / agregador: tem de abster.
  ['COMPRA LOJA AZUL', SHOP, 3], ['COMPRA LOJA VERDE', SHOP, 3],
  ['COMPRA SANTA RITA', HEALTH, 3], ['COMPRA SANTA CLARA', HEALTH, 3],
  ['COMPRA SILVA CARNES', FOOD, 3], ['COMPRA SILVA FRESCOS', FOOD, 3],
  ['COMPRA SUMUP BANCA ROSA', FOOD, 3], ['COMPRA SUMUP BANCA LILAS', FOOD, 3],
  // Coincidência de nome não prevista por nenhuma guarda (risco residual).
  ['COMPRA AURORA PAES', FOOD, 2], ['COMPRA AURORA DOCES', FOOD, 2]
];

// Por categorizar: [descrição, categoria verdadeira, cêntimos].
const TARGETS = [
  ...[['VELOSA', FOOD], ['TRIGAL', FOOD], ['BRASINHA', EAT], ['FORNALHA', EAT], ['MODARTE', SHOP],
    ['CALCADOSUL', SHOP], ['RODAVIVA', CAR], ['LUBRIMAX', CAR], ['OPTIVIDA', HEALTH], ['DENTALIS', HEALTH]]
    .flatMap(([brand, cat]) => [[`COMPRA ${brand} BARREIRO`, cat, -2500], [`COMPRA 4821 ${brand} SEIXAL`, cat, -1300]]),
  ['COMPRA ZIMBRO LOURES', SHOP, -2000],
  ['COMPRA GIRASSOL SEIXAL', EAT, -2000],
  ['COMPRA LOJA AMARELA', FOOD, -2000],
  ['COMPRA SANTA LUZIA', EAT, -2000],
  ['COMPRA SILVA OCULISTA', HEALTH, -2000],
  ['COMPRA SUMUP BANCA JASMIM', SHOP, -2000],
  ['TRF VELOSA BARREIRO', SHOP, -2000],
  ['COMPRA VELOSA SINTRA', FOOD, -90000],
  ['COMPRA AURORA SEGUROS', CAR, -2000]
];

test('histórico por marca sobe cobertura em revisão sem auto-aplicar', () => {
  const db = initDatabase();
  const acc = Number(db.prepare(
    "INSERT INTO accounts (name, type, initial_balance) VALUES ('Conta', 'BANK', 0)").run().lastInsertRowid);
  const catId = (name) => db.prepare('SELECT id FROM categories WHERE name = ?').get(name).id;
  const insert = db.prepare(`INSERT INTO transactions
    (account_id, category_id, date, amount, description, type, is_locked)
    VALUES (?, ?, ?, ?, ?, 'EXPENSE', ?)`);
  let day = 0;
  const date = () => new Date(Date.UTC(2025, 0, 1 + 3 * day++)).toISOString().slice(0, 10);
  for (const [desc, cat, reps] of HISTORY) {
    for (let i = 0; i < reps; i += 1) insert.run(acc, catId(cat), date(), -1500 - day, desc, 1);
  }
  const truth = new Map(TARGETS.map(([desc, cat, cents]) => [
    Number(insert.run(acc, null, date(), cents, desc, 0).lastInsertRowid), catId(cat)]));

  const measure = (items) => {
    const hit = items.filter((i) => truth.has(i.transaction_id) && i.category_id);
    const ok = hit.filter((i) => i.category_id === truth.get(i.transaction_id)).length;
    return { cobertos: hit.length, certos: ok, falsos_positivos: hit.length - ok };
  };
  const suggestions = computeAllSuggestions().allSuggestions;
  // O preview só devolve grupos: cruza pela chave do comerciante.
  const groups = batchReview({}).groups;
  const batch = TARGETS.flatMap(([desc], i) => {
    const group = groups.find((g) => g.group_key === merchantKey(desc));
    return group ? [{ transaction_id: [...truth.keys()][i], category_id: group.category_id }] : [];
  });
  const auto = runCalibratedAutomation({});
  console.log(`alvos ${truth.size} | sugestões ${JSON.stringify(measure(suggestions))} | lote>=70 ${JSON.stringify(measure(batch))} | auto ${auto.applied}`);

  assert.equal(auto.applied, 0, 'nada é auto-aplicado');
  const brand = suggestions.filter((s) => s.reasons.includes('BRAND_HISTORY'));
  assert.ok(brand.every((s) => s.confidence === 0.75), 'sempre faixa de revisão');
  assert.ok(measure(brand).cobertos >= 20);
  assert.equal(measure(brand).falsos_positivos, 1, 'só a coincidência residual conhecida');
});
