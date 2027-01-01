// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runScenario(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-suggest-'));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: backendDir,
    env: { ...process.env, DB_PATH: path.join(dir, 'test.sqlite') },
    encoding: 'utf-8'
  });
  return JSON.parse(out.trim().split('\n').at(-1));
}

// Main Logic
test('screenshot 23dez: sem loop 409, COMPRA positiva sem categoria de despesa, BK é Restaurantes e Cafés', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import { getOrganizationSuggestions, applyOrganizationSuggestions } from './src/services/organizationService.js';
    const db = initDatabase();
    const account = Number(db.prepare("INSERT INTO accounts (name, type) VALUES ('Conta Sintética', 'BANK')").run().lastInsertRowid);
    const cat = (name) => db.prepare('SELECT id FROM categories WHERE name = ?').get(name).id;
    const insert = db.prepare('INSERT INTO transactions (account_id, category_id, date, amount, description, type) VALUES (?, ?, ?, ?, ?, ?)');
    // Histórico errado: BK no Fojo categorizado como Transportes.
    for (const d of ['2026-01-01', '2026-02-01', '2026-03-01']) {
      insert.run(account, cat('Transportes'), d, -1720, 'COMPRA *1175 BK17333 NO DO FOJO VILA NOVA DE', 'EXPENSE');
    }
    const bk = Number(insert.run(account, null, '2026-06-24', -1720, 'COMPRA *1175 BK17333 NO DO FOJO VILA NOVA DE', 'EXPENSE').lastInsertRowid);
    // Histórico de compras negativas; alvos positivos são reembolsos/anulações.
    for (const d of ['2026-01-02', '2026-02-02', '2026-03-02']) {
      insert.run(account, cat('Supermercado'), d, -1432, 'COMPRA *8572 PINGO DOCE COIMBROES VILA NOVA DE', 'EXPENSE');
      insert.run(account, cat('Restaurantes e Cafés'), d, -1200, 'COMPRA *8572 MCDONALDS MATOSINHOS', 'EXPENSE');
    }
    const pingo = Number(insert.run(account, null, '2020-08-14', 1432, 'COMPRA *8572 PINGO DOCE COIMBROES VILA NOVA DE', 'INCOME').lastInsertRowid);
    const mcd = Number(insert.run(account, null, '2019-11-22', 1200, 'COMPRA *8572 MCDONALDS MATOSINHOS', 'INCOME').lastInsertRowid);
    // Sugestão de baixa confiança (<80%) para o aplicar-todas com min 0.
    insert.run(account, cat('Supermercado'), '2026-01-03', -900, 'LOJA EXEMPLO LISBOA', 'EXPENSE');
    const low = Number(insert.run(account, null, '2026-01-04', -900, 'LOJA EXEMPLO LISBOA', 'EXPENSE').lastInsertRowid);
    const before = getOrganizationSuggestions();
    const byId = Object.fromEntries(before.suggestions.map((s) => [s.transaction_id, s]));
    let applied = null; let conflict = null;
    try {
      applied = applyOrganizationSuggestions({ apply_all: true, min_confidence: 0, manual_confirmation: true, excluded_ids: [], expected_total: before.total_suggestions, learn: true });
    } catch (e) { conflict = e.statusCode || e.status; }
    console.log(JSON.stringify({
      total: before.total_suggestions,
      bk: byId[bk] || null, pingo: byId[pingo] || null, mcd: byId[mcd] || null, low: byId[low] || null,
      applied: applied?.applied ?? null, conflict
    }));
  `);
  assert.equal(result.bk?.category_name, 'Restaurantes e Cafés');
  assert.ok(!result.pingo?.category_id, 'COMPRA positiva não recebe categoria de despesa');
  assert.ok(!result.mcd?.category_id, 'COMPRA positiva não recebe categoria de despesa');
  assert.ok(result.low && result.low.confidence < 0.8);
  assert.equal(result.conflict, null);
  assert.equal(result.applied, result.total);
});

test('categorização inicial sem criar categorias: apagada fica NULL, vários ficheiros sem erro', () => {
  const result = runScenario(`
    import { initDatabase } from './src/db/database.js';
    import * as importService from './src/services/importService.js';
    const db = initDatabase();
    db.prepare("DELETE FROM categories WHERE name = 'Restaurantes e Cafés'").run();
    const file = (day, amount, balance, place) => ({
      fileBuffer: Buffer.from('Data Operação;Descrição;Montante;Saldo\\n' + day + '/01/2026;COMPRA MCDONALDS ' + place + ';-' + amount + ';' + balance + '\\n', 'utf-8'),
      originalName: 'santander-' + day + '.csv'
    });
    const first = await importService.importBatchAsync({ files: [file('02', '12,00', '88,00', 'LISBOA')], createDetectedAccount: true });
    const second = await importService.importBatchAsync({ files: [file('10', '13,00', '75,00', 'PORTO')], createDetectedAccount: true });
    const third = await importService.importBatchAsync({ files: [file('20', '14,00', '61,00', 'GAIA')], createDetectedAccount: true });
    console.log(JSON.stringify({
      ok: [first.ok_files, second.ok_files, third.ok_files],
      errors: [first.files[0].error, second.files[0].error, third.files[0].error],
      categories: db.prepare("SELECT COUNT(*) n FROM categories WHERE name = 'Restaurantes e Cafés'").get().n,
      categorized: db.prepare("SELECT COUNT(*) n FROM transactions t JOIN categories c ON c.id = t.category_id WHERE c.name = 'Restaurantes e Cafés'").get().n
    }));
  `);
  assert.deepEqual(result.ok, [1, 1, 1], JSON.stringify(result.errors));
  assert.equal(result.categories, 0, 'importação nunca recria a categoria apagada');
  assert.equal(result.categorized, 0);
});
