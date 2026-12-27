// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-cat-pr1-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const { merchantKey, isGenericKeyword, canonicalDescription } = await import('../src/utils/merchant.js');
const { matchPortugueseEntitySpec, resolveSemanticCategoryId } = await import('../src/services/automationService.js');
const { initDatabase } = await import('../src/db/database.js');
const importService = await import('../src/services/importService.js');

test('prefixos genéricos nunca agrupam nem sugerem (BITO/ESTRANG/MBWAY/COB REC)', () => {
  for (const desc of [
    'DÉBITO DIRETO', 'DEBITO DIRETO', 'COB REC', 'TRF MBWAY', 'TRF',
    'COMPRA ESTRANG', 'COMPRA', 'PAG SERV', 'PAG', 'IMPOSTO',
    'LEVANTAMENTO NUMERARIO'
  ]) {
    assert.equal(isGenericKeyword(merchantKey(desc) || desc), true, desc);
    assert.notEqual(merchantKey(desc), 'BITO DIRETO', desc);
  }
  assert.equal(merchantKey('DÉBITO DIRETO'), '');
  assert.equal(merchantKey('COMPRA ESTRANG'), '');
  assert.equal(merchantKey('TRF MBWAY'), '');
  assert.equal(merchantKey('COB REC'), '');
  // Com credor/comerciante real, a chave é a entidade — sem prefixo.
  assert.equal(merchantKey('DÉBITO DIRETO EDP COMERCIAL'), 'EDP COMERCIAL');
  assert.equal(merchantKey('COMPRA ESTRANG SPOTIFY DUBLIN'), 'SPOTIFY DUBLIN');
  assert.equal(merchantKey('TRF MBWAY JOAO SILVA'), 'JOAO SILVA');
});

test('canonicalDescription: entidade MB 5 dígitos e estrangeiro', () => {
  const pag = canonicalDescription('PAG SERV ENT 10297 REF 123456789');
  assert.equal(pag.mb_entity, '10297');
  assert.equal(canonicalDescription('COMPRA ESTRANG SPOTIFY').is_foreign, true);
  assert.equal(canonicalDescription('COMPRA CONTINENTE').is_foreign, false);
  assert.equal(canonicalDescription('COMPRA CONTINENTE').mb_entity, null);
});

test('léxico PT: chaves semânticas, tetos 92/75, fronteira de palavra', () => {
  const cases = [
    ['COMPRA CONTINENTE MODELO', 'GROCERIES', 92],
    ['COMPRA PINGO DOCE', 'GROCERIES', 92],
    ['DÉBITO DIRETO MEO', 'TELECOM', 92],
    ['COMPRA ESTRANG SPOTIFY', 'TELECOM', 92],
    ['COMPRA BK17333', 'RESTAURANTS', 92],
    ['COMPRA GALP ENERGIA', 'TRANSPORT', 92],
    ['DEBITO DIRETO EDP', 'HOUSING', 92],
    ['FARMACIA CENTRAL', 'HEALTH', 92],
    ['COMISSAO MANUTENCAO', 'BANK_FEES', 92],
    ['IMPOSTO DO SELO', 'BANK_FEES', 92],
    ['COMPRA AMAZON EU', 'SHOPPING', 75],
    ['COMPRA APPLE COM', 'TELECOM', 75],
    ['COMPRA UBER TRIP', 'TRANSPORT', 75],
    ['COMPRA WORTEN', 'SHOPPING', 75]
  ];
  for (const [desc, key, confidence] of cases) {
    assert.deepEqual(matchPortugueseEntitySpec(desc), { semanticKey: key, confidence }, desc);
  }
  // Substrings perigosas não casam dentro de outra palavra.
  assert.equal(matchPortugueseEntitySpec('COMPRA NOSSO MERCADO'), null);
  assert.equal(matchPortugueseEntitySpec('TRF MBWAY JOAO'), null);
  assert.equal(matchPortugueseEntitySpec('DÉBITO DIRETO'), null);
});

test('resolver semântico: nomes antigos e novos, fail-closed, nunca cria', () => {
  const oldDb = [
    { id: 1, name: 'Casa & Serviços' }, { id: 2, name: 'Restauração' },
    { id: 3, name: 'Lazer & Subscrições' }, { id: 4, name: 'Salário' }
  ];
  assert.equal(resolveSemanticCategoryId('HOUSING', oldDb), 1);
  assert.equal(resolveSemanticCategoryId('RESTAURANTS', oldDb), 2);
  assert.equal(resolveSemanticCategoryId('TELECOM', oldDb), 3);
  assert.equal(resolveSemanticCategoryId('SALARY', oldDb), 4);
  assert.equal(resolveSemanticCategoryId('EDUCATION', oldDb), null);
  const newDb = [{ id: 9, name: 'Casa e Serviços' }, { id: 10, name: 'Telecomunicações e Subscrições' }];
  assert.equal(resolveSemanticCategoryId('HOUSING', newDb), 9);
  assert.equal(resolveSemanticCategoryId('TELECOM', newDb), 10);
  // Ambíguo (duplicado só difere em acento) -> null, não adivinha.
  const ambiguous = [{ id: 1, name: 'Saúde' }, { id: 2, name: 'Saude' }];
  assert.equal(resolveSemanticCategoryId('HEALTH', ambiguous), null);
  assert.equal(resolveSemanticCategoryId('INEXISTENTE', oldDb), null);
});

test('seed novo: 18 categorias; suggestRules sem genéricos', () => {
  const db = initDatabase();
  const categories = db.prepare('SELECT name, type FROM categories ORDER BY id').all();
  assert.equal(categories.length, 18);
  assert.equal(categories.filter((c) => c.type === 'BOTH').length, 5);
  const account = db.prepare("SELECT id FROM accounts WHERE name = 'Dinheiro'").get().id;
  const insert = db.prepare(
    "INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, '2026-01-01', -1000, ?, 'EXPENSE')"
  );
  for (let i = 0; i < 5; i += 1) {
    insert.run(account, 'DÉBITO DIRETO');
    insert.run(account, 'TRF MBWAY');
    insert.run(account, 'COMPRA ESTRANG');
    insert.run(account, 'COB REC');
    insert.run(account, 'COMPRA CONTINENTE MODELO');
  }
  const suggestions = importService.suggestRules(3);
  const keywords = suggestions.map((s) => s.keyword);
  for (const generic of ['BITO DIRETO', 'DEBITO DIRETO', 'TRF MBWAY', 'COMPRA ESTRANG', 'COB REC']) {
    assert.ok(!keywords.includes(generic), generic);
  }
  assert.ok(keywords.some((k) => k.includes('CONTINENTE')));
});
