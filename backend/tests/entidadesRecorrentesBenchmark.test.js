// Benchmark sintético PT: agregadores de pagamento, pessoas em TRF/MB Way
// e débitos diretos recorrentes de montante variável.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fin-ent-')), 'financas.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const { computeAllSuggestions, loadTransactions } = await import('../src/services/organization/suggestions.js');
const { findRecurringCandidates } = await import('../src/services/organization/detection.js');

const FOOD = 'Alimentação e Supermercado';
const SHOP = 'Compras e Vestuário';

test('entidades, pessoas e recorrentes: cobertura sem falsos positivos', () => {
  const db = initDatabase();
  const acc = Number(db.prepare(
    "INSERT INTO accounts (name, type, initial_balance) VALUES ('Conta', 'BANK', 0)").run().lastInsertRowid);
  const catId = (name) => db.prepare('SELECT id FROM categories WHERE name = ?').get(name).id;
  const insert = db.prepare(`INSERT INTO transactions
    (account_id, category_id, date, amount, description, type, is_locked)
    VALUES (?, ?, ?, ?, ?, 'EXPENSE', ?)`);
  const add = (desc, cents, date, cat = null) => Number(insert.run(
    acc, cat ? catId(cat) : null, date, cents, desc, cat ? 1 : 0).lastInsertRowid);

  // --- Agregadores: o comerciante já é conhecido sem o agregador. ---
  const merchants = [['VELOSA ARTESANAL', FOOD], ['TRIGAL DOURADO', FOOD], ['MODARTE ATELIER', SHOP],
    ['ZIMBRO OFICIOS', SHOP]];
  merchants.forEach(([name, cat], i) => {
    for (let n = 0; n < 3; n += 1) add(`COMPRA ${name}`, -1200, `2025-01-${String(10 + n).padStart(2, '0')}`, cat);
  });
  const aggregators = ['SUMUP', 'ZETTLE', 'STRIPE', 'KLARNA'];
  const categoryTruth = new Map(merchants.map(([name, cat], i) => [
    add(`COMPRA ${aggregators[i]} *${name}`, -1500, `2025-05-${10 + i}`), catId(cat)]));

  // --- Pessoas. ---
  const person = (name, keywords) => Number(db.prepare(
    'INSERT INTO people (name, match_keywords) VALUES (?, ?)').run(name, keywords).lastInsertRowid);
  const ana = person('Ana Prado', 'ANA');
  const rui = person('Rui Sequeira', 'RUI SEQUEIRA');
  person('Marta Lobo', 'MARTA');
  person('Marta Viana', 'MARTA');
  const personTruth = new Map([
    [add('TRF MBWAY ANA', -1000, '2025-06-01'), ana],
    [add('TRF MBWAY RUI SEQUEIRA', -1000, '2025-06-02'), rui],
    // Armadilhas: substring dentro de outra palavra e homónimos.
    [add('COMPRA BANANA REPUBLICA', -3000, '2025-06-03'), null],
    [add('COMPRA SANTANA MOVEIS', -3000, '2025-06-04'), null],
    [add('TRF MBWAY MARTA', -1000, '2025-06-05'), null]
  ]);

  // --- Recorrentes (6 meses). ---
  const series = (desc, cents, days = [5, 5, 6, 5, 4, 5]) => cents.forEach((c, i) =>
    add(desc, -c, `2025-0${i + 1}-${String(days[i]).padStart(2, '0')}`));
  series('DEBITO DIRETO LUZ NORTENHA', [4100, 7900, 6800, 3900, 3100, 5200]);
  series('DEBITO DIRETO AGUA SERRANA', [1800, 2600, 1500, 3100, 2200, 1400]);
  series('DD GASOSA RESIDENCIAL', [2500, 4400, 4900, 2100, 1700, 3000]);
  series('DEBITO DIRETO CLUBE FIXO', [3000, 3000, 3000, 3000, 3000, 3000]);
  const recurringTruth = ['LUZ NORTENHA', 'AGUA SERRANA', 'GASOSA RESIDENCIAL', 'CLUBE FIXO'];
  // Armadilhas: compras mensais, datas irregulares, valor grande, canal
  // sem comerciante e variação extrema.
  series('COMPRA MERCEARIA PONTUAL', [2000, 6500, 3300, 9000, 1500, 4800]);
  series('DEBITO DIRETO SOLTO IRREGULAR', [2000, 6500, 3300, 9000, 1500, 4800], [1, 27, 2, 26, 3, 25]);
  series('DEBITO DIRETO OBRAS MAIORES', [60000, 90000, 52000, 110000, 70000, 95000]);
  series('DEBITO DIRETO PAYPAL EUROPE', [900, 4200, 1800, 3900, 1100, 2600]);
  series('DEBITO DIRETO CAOTICO TOTAL', [500, 9000, 700, 15000, 400, 12000]);

  const suggestions = new Map(computeAllSuggestions().allSuggestions.map((s) => [s.transaction_id, s]));
  const score = (truth, field) => {
    let ok = 0; let wrong = 0;
    for (const [id, expected] of truth) {
      const got = suggestions.get(id)?.[field] ?? null;
      if (got !== null) { if (got === expected) ok += 1; else wrong += 1; }
    }
    return { certos: ok, falsos_positivos: wrong };
  };
  const found = findRecurringCandidates(db, loadTransactions(db)).map((c) => c.keyword);
  const recurring = {
    certos: found.filter((k) => recurringTruth.includes(k)).length,
    falsos_positivos: found.filter((k) => !recurringTruth.includes(k)).length
  };
  const category = score(categoryTruth, 'category_id');
  const people = score(personTruth, 'person_id');
  console.log(`agregadores ${JSON.stringify(category)}/4 | pessoas ${JSON.stringify(people)}/2 | recorrentes ${JSON.stringify(recurring)}/4 [${found}]`);

  assert.deepEqual(category, { certos: 4, falsos_positivos: 0 });
  assert.deepEqual(people, { certos: 2, falsos_positivos: 0 });
  assert.deepEqual(recurring, { certos: 4, falsos_positivos: 0 });
});
