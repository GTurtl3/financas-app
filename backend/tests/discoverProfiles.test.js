// Descoberta de perfis: sem lixo de canais/genéricos (dados sintéticos).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-discover-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const { initDatabase, getDatabase } = await import('../src/db/database.js');
initDatabase();
const personService = await import('../src/services/personService.js');

const db = getDatabase();
const accountId = Number(db.prepare(
  "INSERT INTO accounts (name, type) VALUES ('Sintética', 'BANK')"
).run().lastInsertRowid);
const insert = db.prepare(
  "INSERT INTO transactions (account_id, date, amount, description, type) VALUES (?, '2026-01-01', -1000, ?, 'EXPENSE')"
);
function add(description, times = 2) {
  for (let i = 0; i < times; i += 1) insert.run(accountId, description);
}

test('canais/genéricos/códigos não viram perfil; subcomerciante real sim', () => {
  for (const junk of [
    'COB REC 123456', 'COMPRA ESTRANG MBW', 'COMPRA TPA 987654',
    'DEBITO DIRETO-12345', 'COMPRA 123456789', 'PAYPAL EUROPE',
    'REVOLUT', 'TRF MBWAY PARA 912345678'
  ]) add(junk);
  add('PAYPAL *NETFLIX');
  add('COMPRA ESTRANG SPOTIFY');
  add('DEBITO DIRETO-EDP COMERCIAL');
  add('COMPRA TPA CONTINENTE MODELO');

  const names = personService.discoverProfiles().candidates.map((c) => c.name);
  assert.ok(names.includes('Netflix'), names.join(','));
  assert.ok(names.includes('Spotify'), names.join(','));
  assert.ok(names.includes('Edp Comercial'), names.join(','));
  assert.ok(names.includes('Continente Modelo'), names.join(','));
  for (const junk of ['Cob Rec', 'Compra Estrang', 'Mbw', 'Tpa', 'Paypal', 'Revolut']) {
    assert.ok(!names.some((n) => n.includes(junk)), `${junk} em ${names.join(',')}`);
  }
});

test('canal inteiro não decidível; cluster de montante repetido sim', async () => {
  add('DEBITO DIRETO-PAYPAL EUROPE S.-5VN222', 3);
  add('DEBITO DIRETO-PAYPAL EUROPE S.-9AB111', 1);
  db.prepare("UPDATE transactions SET amount = -777 WHERE description LIKE '%9AB111'").run();
  const transactionService = await import('../src/services/transactionService.js');
  const groups = transactionService.getUncategorizedGroups().groups;
  const cluster = groups.find((g) => g.isChannelCluster);
  const rest = groups.find((g) => g.entityKey === 'PAYPAL EUROPE');
  assert.ok(cluster && cluster.decidable && cluster.count >= 3, JSON.stringify(groups.map((g) => g.entityKey)));
  assert.ok(rest && !rest.decidable && rest.isChannel);
});

test('limpeza de perfis: preview, aplicar sem apagar movimentos, desfazer', () => {
  const ins = db.prepare("INSERT INTO people (name, type) VALUES (?, 'ENTITY')");
  const junkId = Number(ins.run('Paypal Europe').lastInsertRowid);
  const depId = Number(ins.run('Dep 123456').lastInsertRowid);
  const levId = Number(ins.run('Lev 98765').lastInsertRowid);
  const cprId = Number(ins.run('Cpr 55555').lastInsertRowid);
  const longCodeId = Number(ins.run('123456789012345').lastInsertRowid);
  const codeId = Number(ins.run('123456').lastInsertRowid);
  const goodId = Number(ins.run('Netflix').lastInsertRowid);
  db.prepare('UPDATE transactions SET person_id = ? WHERE id = (SELECT MIN(id) FROM transactions)')
    .run(junkId);
  const preview = personService.previewProfileCleanup();
  const ids = preview.candidates.map((c) => c.id);
  assert.ok(ids.includes(junkId) && ids.includes(codeId) && ids.includes(depId)
    && ids.includes(levId) && ids.includes(cprId) && ids.includes(longCodeId) && !ids.includes(goodId), JSON.stringify(preview.candidates));
  const txBefore = db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n;
  const applied = personService.applyProfileCleanup({ ids: [junkId, codeId, goodId] });
  assert.equal(applied.removed_count, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n, txBefore);
  assert.ok(db.prepare('SELECT id FROM people WHERE id = ?').get(goodId));
  const undone = personService.undoProfileCleanup(applied.batch_id);
  assert.equal(undone.restored_count, 2);
  assert.ok(db.prepare('SELECT id FROM people WHERE id = ?').get(junkId));
});

test('variantes truncadas fundem numa só pessoa', () => {
  add('TRF MBWAY PARA ANA MARIA S', 1);
  add('TRF MBWAY PARA ANA MARIA SILVA', 1);
  const ana = personService.discoverProfiles().candidates
    .filter((c) => c.name.startsWith('Ana Maria'));
  assert.equal(ana.length, 1);
  assert.equal(ana[0].name, 'Ana Maria Silva');
  assert.equal(ana[0].count, 2);
});
