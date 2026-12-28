// Descoberta online opt-in só empresas + léxico AT.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-company-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const lookup = await import('../src/services/companyLookupService.js');
const { matchPortugueseEntitySpec } = await import('../src/services/automationService.js');

test('AT/Autoridade Tributária -> Impostos determinístico 92', () => {
  assert.deepEqual(matchPortugueseEntitySpec('DÉBITO DIRETO-AT - AUTORIDADE'),
    { semanticKey: 'TAXES', confidence: 92 });
  assert.equal(matchPortugueseEntitySpec('PAG AUTORIDADE TRIBUTARIA').semanticKey, 'TAXES');
});

test('sem consentimento nada sai; pessoa recusada; nome sem sufixo recusado', async () => {
  initDatabase();
  let called = 0;
  const fetchImpl = async () => { called += 1; throw new Error('não devia chamar'); };
  await assert.rejects(() => lookup.previewCompanyLookup({ name: 'ACME LDA' }, { fetchImpl }), /opt-in/);
  await assert.rejects(() => lookup.previewCompanyLookup(
    { consent: true, name: 'Joao Silva' }, { fetchImpl }), /sufixo/);
  assert.equal(called, 0);
});

test('preview Wikidata envia só nome normalizado e cacheia local', async () => {
  const db = initDatabase();
  let url = '';
  const fetchImpl = async (u) => { url = u; return { ok: true, text: async () => JSON.stringify(
    { search: [{ label: 'Continente', description: 'supermercado português', id: 'Q1' }] }) }; };
  const res = await lookup.previewCompanyLookup(
    { consent: true, name: 'Continente LDA' }, { fetchImpl });
  assert.match(url, /wikidata\.org/);
  assert.ok(!url.includes('123') && res.sent.name === 'CONTINENTE LDA');
  assert.equal(res.company_name, 'Continente');
  const again = await lookup.previewCompanyLookup(
    { consent: true, name: 'Continente LDA' }, { fetchImpl: async () => { throw new Error('cache'); } });
  assert.equal(again.cached, true);
  assert.ok(db.prepare("SELECT COUNT(*) n FROM company_lookup_cache").get().n >= 1);
});

test('confirmar cria regra local', () => {
  const db = initDatabase();
  const cat = db.prepare("SELECT id FROM categories WHERE name LIKE 'Supermercado%' OR name LIKE 'Alimentação%' LIMIT 1").get();
  const res = lookup.confirmCompanyLookup({ keyword: 'CONTINENTE LDA', category_id: cat.id });
  assert.ok(res.rule_id > 0);
});

test('fetch externo: redirect recusado e corpo gigante recusado', async () => {
  initDatabase();
  let opts;
  const fetchImpl = async (u, o) => { opts = o; return { ok: true, text: async () => 'x'.repeat(200001) }; };
  await assert.rejects(() => lookup.previewCompanyLookup(
    { consent: true, name: 'Gigante LDA' }, { fetchImpl }), /demasiado/);
  assert.equal(opts.redirect, 'error');
});
