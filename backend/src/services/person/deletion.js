// Apagar perfil com snapshot em auditoria e desfazer (ADR 006).
// Extraído de personService.js sem mudança de comportamento;
// personService re-exporta deletePerson/undoDeletePerson.
import { getDatabase } from '../../db/database.js';
import * as personRepo from '../../repositories/personRepository.js';
import { createHttpError } from '../../utils/validation.js';

// Apagar perfil NÃO cascata dívidas em silêncio: com dívidas/acertos é
// preciso confirmação explícita (409 com contagens sem ela) e mesmo assim
// fica snapshot em auditoria para desfazer (pessoa + dívidas + acertos +
// ligações que o SET NULL apagaria).
const PERSON_LINK_TABLES = ['transactions', 'categorization_rules', 'recurring_payments', 'bills'];

export function deletePerson(id, { confirm = false } = {}) {
  const existing = personRepo.findById(id);
  if (!existing) {
    throw createHttpError(404, 'Perfil não encontrado.');
  }
  const db = getDatabase();
  const debts = db.prepare('SELECT * FROM debts WHERE person_id = ? ORDER BY id').all(id);
  const settlements = db.prepare('SELECT * FROM debt_settlements WHERE person_id = ? ORDER BY id').all(id);
  if ((debts.length || settlements.length) && !confirm) {
    const error = createHttpError(409,
      `Este perfil tem ${debts.length} dívida(s) e ${settlements.length} acerto(s). `
      + 'Apagar remove-os também. Confirma para continuar (podes desfazer depois).');
    error.code = 'PERSON_HAS_DEBTS';
    error.details = { debts: debts.length, settlements: settlements.length };
    throw error;
  }
  return db.transaction(() => {
    const links = {};
    for (const table of PERSON_LINK_TABLES) {
      links[table] = db.prepare(`SELECT id FROM ${table} WHERE person_id = ?`).all(id).map((r) => r.id);
    }
    const audit = db.prepare(
      "INSERT INTO audit_log (action, entity, entity_id, details) VALUES ('PERSON_DELETE', 'person', ?, ?)"
    ).run(id, JSON.stringify({ person: existing, debts, settlements, links }));
    personRepo.remove(id);
    return {
      deleted: true,
      batch_id: Number(audit.lastInsertRowid),
      undoable: true,
      deleted_debts: debts.length,
      deleted_settlements: settlements.length
    };
  })();
}

export function undoDeletePerson(batchId) {
  const db = getDatabase();
  const entry = db.prepare('SELECT * FROM audit_log WHERE id = ?').get(Number(batchId));
  if (!entry || entry.action !== 'PERSON_DELETE' || entry.undone_at) {
    throw createHttpError(400, 'Esta ação não pode ser desfeita.');
  }
  const { person, debts = [], settlements = [], links = {} } = JSON.parse(entry.details || '{}');
  return db.transaction(() => {
    if (!db.prepare('SELECT id FROM people WHERE id = ?').get(person.id)) {
      db.prepare(`INSERT INTO people (id, name, type, match_keywords, notes, created_at)
        VALUES (?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`)
        .run(person.id, person.name, person.type, person.match_keywords, person.notes, person.created_at || null);
    }
    for (const debt of debts) {
      if (db.prepare('SELECT id FROM debts WHERE id = ?').get(debt.id)) continue;
      const txId = debt.transaction_id
        && db.prepare('SELECT id FROM transactions WHERE id = ?').get(debt.transaction_id)
        ? debt.transaction_id : null;
      db.prepare(`INSERT INTO debts (id, person_id, transaction_id, direction, amount, description, date, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`)
        .run(debt.id, person.id, txId, debt.direction, debt.amount, debt.description,
          debt.date, debt.status, debt.created_at || null);
    }
    for (const settlement of settlements) {
      if (db.prepare('SELECT id FROM debt_settlements WHERE id = ?').get(settlement.id)) continue;
      const debtId = settlement.debt_id
        && db.prepare('SELECT id FROM debts WHERE id = ?').get(settlement.debt_id)
        ? settlement.debt_id : null;
      const txId = settlement.transaction_id
        && db.prepare('SELECT id FROM transactions WHERE id = ?').get(settlement.transaction_id)
        ? settlement.transaction_id : null;
      db.prepare(`INSERT INTO debt_settlements
        (id, person_id, debt_id, transaction_id, direction, payment_method, amount, date, notes,
         original_transaction_type, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`)
        .run(settlement.id, person.id, debtId, txId, settlement.direction,
          settlement.payment_method, settlement.amount, settlement.date,
          settlement.notes, settlement.original_transaction_type ?? null,
          settlement.created_at || null);
    }
    for (const table of PERSON_LINK_TABLES) {
      const stmt = db.prepare(`UPDATE ${table} SET person_id = ? WHERE id = ? AND person_id IS NULL`);
      for (const rowId of links[table] || []) stmt.run(person.id, rowId);
    }
    db.prepare("UPDATE audit_log SET undone_at = datetime('now') WHERE id = ?").run(entry.id);
    return { undone: true, batch_id: entry.id, person_id: person.id };
  })();
}
