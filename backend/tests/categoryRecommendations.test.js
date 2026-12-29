// Categorias recomendadas: preview inventa, confirmação cria/aplica, undo repõe.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fin-catrec-')), 'financas.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const svc = await import('../src/services/categoryRecommendationsService.js');
const { undoCleanupAction } = await import('../src/services/cleanupService.js');

test('preview não cria; confirmar renomeia/aplica; undo remove; rejeitar esconde', () => {
  const db = initDatabase();
  const acc = Number(db.prepare("INSERT INTO accounts (name,type,initial_balance) VALUES ('Conta','BANK',0)").run().lastInsertRowid);
  db.prepare("DELETE FROM categories WHERE name IN ('Animais','Educação e Formação','Educação')").run();
  db.prepare("INSERT INTO categories (name,type) VALUES ('Animais de Estimação','EXPENSE')").run();
  const insert = db.prepare(`INSERT INTO transactions (account_id,date,amount,description,type) VALUES (?,?,?,?, 'EXPENSE')`);
  insert.run(acc,'2026-01-01',-3000,'COMPRA CLINICA VETERINARIA EXEMPLO');
  insert.run(acc,'2026-02-01',-2500,'COMPRA PET SHOP EXEMPLO');
  insert.run(acc,'2026-01-02',-9000,'COMPRA UNIVERSIDADE EXEMPLO');
  const before = db.prepare('SELECT COUNT(*) n FROM categories').get().n;
  const preview = svc.getCategoryRecommendations();
  assert.equal(db.prepare('SELECT COUNT(*) n FROM categories').get().n, before, 'preview não cria');
  const pets = preview.recommendations.find((r) => r.semantic_key === 'PETS');
  assert.equal(pets.suggested_name_en, 'Pets'); assert.equal(pets.transaction_count, 2);
  assert.equal(pets.impact_cents, 5500); assert.ok(pets.similar_categories.length);
  assert.throws(() => svc.confirmCategoryRecommendation({ semantic_key:'PETS' }), /Confirma/);
  const done = svc.confirmCategoryRecommendation({ confirm:true, semantic_key:'PETS', name:'Animais e Veterinário', apply_transactions:true, expected_count:2 });
  assert.equal(done.created_category, true); assert.equal(done.applied_count, 2);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM transactions WHERE category_id=?').get(done.category.id).n, 2);
  undoCleanupAction(done.batch_id);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM categories WHERE id=?').get(done.category.id).n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM transactions WHERE category_id IS NULL').get().n, 3);
  svc.dismissCategoryRecommendation({ confirm:true, semantic_key:'EDUCATION' });
  assert.ok(!svc.getCategoryRecommendations().recommendations.some((r) => r.semantic_key === 'EDUCATION'));
});
