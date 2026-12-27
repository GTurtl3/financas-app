import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-onboarding-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const importService = await import('../src/services/importService.js');
const csv = Buffer.from(
  'Data Operação;Descrição;Montante;Saldo\n02/01/2026;COMPRA CONTINENTE;-25,50;74,50\n03/01/2026;TRANSFERENCIA;200,00;274,50\n',
  'utf-8'
);
test('onboarding: extrato bancário nunca cai em Dinheiro por defeito', async () => {
  const db = initDatabase();
  const cash = db.prepare("SELECT id FROM accounts WHERE name='Dinheiro'").get();
  const refused = await importService.importBatchAsync({
    accountId: cash.id, files: [{ fileBuffer: csv, originalName: 'santander-janeiro.csv' }]
  });
  assert.equal(refused.ok_files, 0);
  assert.match(refused.files[0].error, /não de Dinheiro/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM transactions').get().n, 0);
});
test('onboarding: conta detetada criada e categorização inicial automática', async () => {
  const db = initDatabase();
  const result = await importService.importBatchAsync({
    files: [{ fileBuffer: csv, originalName: 'santander-janeiro.csv' }], createDetectedAccount: true
  });
  assert.equal(result.ok_files, 1);
  const tx = db.prepare(`SELECT a.name account, c.name category FROM transactions t
    JOIN accounts a ON a.id=t.account_id LEFT JOIN categories c ON c.id=t.category_id
    WHERE t.description LIKE '%CONTINENTE%'`).get();
  assert.match(tx.account, /Santander/);
  assert.equal(tx.category, 'Alimentação e Supermercado');
});
test('onboarding UI: sem conta por defeito, detetada marcada', () => {
  const s = fs.readFileSync(new URL('../../frontend/src/components/imports/StatementUploadCard.vue', import.meta.url), 'utf8')
    + fs.readFileSync(new URL('../../frontend/src/composables/useStatementUpload.js', import.meta.url), 'utf8');
  assert.doesNotMatch(s, /selectedAccountId\.value = accounts\[0\]/);
  assert.match(s, /const createDetected = ref\(true\)/);
  assert.match(s, /cashMismatch/);
});
