// Imports
import { getDatabase } from '../db/database.js';
import { createHttpError } from '../utils/validation.js';
import { undoOrganizationBatch, undoDuplicateAction } from './organizationService.js';
import { undoQuarantineBulk } from './importService.js';
import { undoBulkCreateProfiles, undoDeletePerson } from './personService.js';
import { undoCleanupAction } from './cleanupService.js';
import { undoAutoLinkTransfers } from './transactionService.js';

// Main Logic
// Registo de auditoria local. Nunca guardar segredos/passphrases em details.
export function logAudit(action, entity = null, entityId = null, details = null) {
  try {
    getDatabase().prepare(
      'INSERT INTO audit_log (action, entity, entity_id, details) VALUES (?, ?, ?, ?)'
    ).run(action, entity, entityId, details ? JSON.stringify(details) : null);
  } catch {
    // Auditoria nunca deve bloquear a ação principal
  }
}

export function listAudit(limit = 50) {
  return getDatabase().prepare(
    'SELECT * FROM audit_log ORDER BY id DESC LIMIT ?'
  ).all(Math.min(Math.max(limit, 1), 200)).map((row) => ({
    ...row,
    details: row.details ? JSON.parse(row.details) : null,
    undoable: ['TRANSACTION_DELETE', 'ORGANIZATION_BATCH', 'QUARANTINE_BULK', 'TRANSACTION_BULK', 'TRANSACTION_BULK_DELETE', 'PEOPLE_BULK', 'DUPLICATE_DELETE', 'DUPLICATE_DISMISSED', 'RECURRING_DISMISSED', 'RECURRING_CREATED', 'ACCOUNT_MERGE', 'PEOPLE_MERGE', 'RULE_CLEANUP', 'CATEGORY_MERGE', 'TAG_MERGE', 'PERSON_DELETE', 'TRANSFER_AUTO_LINK'].includes(row.action) && !row.undone_at
  }));
}

export function undoAuditEntry(id) {
  const db = getDatabase();
  const entry = db.prepare('SELECT * FROM audit_log WHERE id = ?').get(id);
  if (!entry) throw createHttpError(404, 'Registo de auditoria não encontrado.');
  if (entry.action === 'ORGANIZATION_BATCH' && !entry.undone_at) return undoOrganizationBatch(id);
  if (['DUPLICATE_DELETE', 'DUPLICATE_DISMISSED', 'RECURRING_DISMISSED', 'RECURRING_CREATED'].includes(entry.action) && !entry.undone_at) return undoDuplicateAction(id);
  if (['ACCOUNT_MERGE', 'PEOPLE_MERGE', 'RULE_CLEANUP', 'CATEGORY_MERGE', 'TAG_MERGE'].includes(entry.action) && !entry.undone_at) return undoCleanupAction(id);
  if (entry.action === 'QUARANTINE_BULK' && !entry.undone_at) return undoQuarantineBulk(id);
  if (entry.action === 'PEOPLE_BULK' && !entry.undone_at) return undoBulkCreateProfiles(id);
  if (entry.action === 'PERSON_DELETE' && !entry.undone_at) return undoDeletePerson(id);
  if (entry.action === 'TRANSFER_AUTO_LINK' && !entry.undone_at) return undoAutoLinkTransfers(id);
  if (entry.action === 'TRANSACTION_BULK' && !entry.undone_at) {
    const { snapshot = [] } = JSON.parse(entry.details || '{}');
    return db.transaction(() => {
      for (const item of snapshot) {
        db.prepare('UPDATE transactions SET category_id = ?, person_id = ?, type = ? WHERE id = ?')
          .run(item.category_id, item.person_id, item.type, item.transaction_id);
        db.prepare('DELETE FROM transaction_tags WHERE transaction_id = ?').run(item.transaction_id);
        for (const tagId of item.tag_ids || []) {
          db.prepare('INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)').run(item.transaction_id, tagId);
        }
      }
      db.prepare("UPDATE audit_log SET undone_at = datetime('now') WHERE id = ?").run(id);
      return { undone: snapshot.length, batch_id: entry.id };
    })();
  }
  if (entry.action === 'TRANSACTION_BULK_DELETE' && !entry.undone_at) {
    const { snapshot = [] } = JSON.parse(entry.details || '{}');
    return db.transaction(() => {
      const idMap = new Map();
      for (const s of snapshot) {
        const r = db.prepare(`INSERT INTO transactions (account_id, category_id, person_id, date, amount,
          description, notes, type, external_hash, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(s.account_id, s.category_id ?? null, s.person_id ?? null, s.date, s.amount,
            s.description, s.notes ?? null, s.type, s.external_hash ?? null, s.source || 'MANUAL');
        idMap.set(s.id, Number(r.lastInsertRowid));
        for (const tagId of s.tag_ids || []) {
          db.prepare('INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)').run(Number(r.lastInsertRowid), tagId);
        }
      }
      for (const s of snapshot) {
        if (s.linked_transaction_id && idMap.has(s.linked_transaction_id)) {
          db.prepare('UPDATE transactions SET linked_transaction_id = ? WHERE id = ?')
            .run(idMap.get(s.linked_transaction_id), idMap.get(s.id));
        }
      }
      db.prepare("UPDATE audit_log SET undone_at = datetime('now') WHERE id = ?").run(id);
      return { undone: snapshot.length, batch_id: entry.id };
    })();
  }
  if (entry.action !== 'TRANSACTION_DELETE' || entry.undone_at) {
    throw createHttpError(400, 'Esta ação não pode ser desfeita.');
  }
  const snapshot = JSON.parse(entry.details || '{}').snapshot;
  if (!snapshot) throw createHttpError(400, 'Sem snapshot para desfazer.');

  const restore = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO transactions (
        account_id, category_id, person_id, date, amount, description,
        notes, type, external_hash, source
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      snapshot.account_id, snapshot.category_id ?? null, snapshot.person_id ?? null,
      snapshot.date, snapshot.amount, snapshot.description, snapshot.notes ?? null,
      snapshot.type, snapshot.external_hash ?? null, snapshot.source || 'MANUAL'
    );
    const newId = Number(result.lastInsertRowid);
    for (const tagId of snapshot.tag_ids || []) {
      db.prepare('INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)')
        .run(newId, tagId);
    }
    db.prepare("UPDATE audit_log SET undone_at = datetime('now') WHERE id = ?").run(id);
    return newId;
  });
  const newId = restore();
  logAudit('TRANSACTION_DELETE_UNDONE', 'transaction', newId, { audit_id: id });
  return { restored_transaction_id: newId };
}
