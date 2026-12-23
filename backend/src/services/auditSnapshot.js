// Snapshot pós-ação (audit_log.after_json) e deteção de conflito no undo:
// se algum movimento foi editado depois do lote (updated_at ou campos
// divergem do after), desfazer apagaria essa edição — 409, salvo force
// explícito de quem chama. Entradas antigas sem after_json não têm como
// detetar e mantêm o comportamento anterior (undo direto).
import { createHttpError } from '../utils/validation.js';

const COMPARED_FIELDS = [
  'category_id', 'person_id', 'type', 'linked_transaction_id',
  'is_locked', 'classification_source', 'updated_at'
];

export function captureAfterState(db, transactionIds) {
  const ids = [...new Set(transactionIds.map(Number).filter(Boolean))];
  return ids.map((id) => {
    const tx = db.prepare(`SELECT id, category_id, person_id, type,
      linked_transaction_id, is_locked, classification_source, updated_at
      FROM transactions WHERE id = ?`).get(id);
    if (!tx) return { transaction_id: id, missing: true };
    return {
      transaction_id: id,
      category_id: tx.category_id, person_id: tx.person_id, type: tx.type,
      linked_transaction_id: tx.linked_transaction_id,
      is_locked: tx.is_locked, classification_source: tx.classification_source,
      updated_at: tx.updated_at,
      tag_ids: db.prepare(
        'SELECT tag_id FROM transaction_tags WHERE transaction_id = ? ORDER BY tag_id'
      ).all(id).map((r) => r.tag_id)
    };
  });
}

export function assertUndoNoConflict(db, entry, { force = false } = {}) {
  if (force || !entry?.after_json) return;
  let after;
  try { after = JSON.parse(entry.after_json); } catch { return; }
  const items = Array.isArray(after) ? after : after.snapshot;
  if (!Array.isArray(items) || !items.length) return;
  const conflicts = [];
  for (const item of items) {
    const current = captureAfterState(db, [item.transaction_id])[0];
    if (!current || current.missing) { conflicts.push(item.transaction_id); continue; }
    const fieldDiff = COMPARED_FIELDS.some(
      (field) => (current[field] ?? null) !== (item[field] ?? null));
    const tagDiff = JSON.stringify(current.tag_ids || [])
      !== JSON.stringify([...(item.tag_ids || [])].sort((a, b) => a - b));
    if (fieldDiff || tagDiff) conflicts.push(item.transaction_id);
  }
  if (conflicts.length) {
    const error = createHttpError(409,
      'Este lote já foi editado depois de aplicado. Desfazer apagaria essa edição; confirma explicitamente para forçar.');
    error.code = 'UNDO_CONFLICT';
    error.conflicting_transaction_ids = conflicts;
    throw error;
  }
}
