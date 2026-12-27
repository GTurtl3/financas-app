// Revisão de duplicados/recorrentes (extraído de organizationService,
// ADR 006): mesma lógica e API pública; nunca apagar automático.
import { getDatabase } from '../../db/database.js';
import { createHttpError } from '../../utils/validation.js';
import { normalizeText, merchantKey } from '../../utils/merchant.js';
import { restoreTransactionRefs, snapshotTransactionRefs } from '../../utils/transactionRefs.js';
import { ensureReviewTables, pairKey, findRecurringCandidates, isFalseDuplicatePair, ROUTINE_MIN_OCCURRENCES } from './detection.js';
import { loadTransactions } from './suggestions.js';

// --- Duplicate / recurring review (nunca apagar automático) ---
export function dismissedDuplicatePairs(db) {
  ensureReviewTables(db);
  return new Set(db.prepare('SELECT transaction_a_id, transaction_b_id FROM duplicate_dismissals').all()
    .map((r) => pairKey(r.transaction_a_id, r.transaction_b_id)));
}

function loadPair(db, aId, bId) {
  const a = db.prepare('SELECT * FROM transactions WHERE id = ?').get(Number(aId));
  const b = db.prepare('SELECT * FROM transactions WHERE id = ?').get(Number(bId));
  if (!a || !b || a.id === b.id) throw createHttpError(404, 'Movimento não encontrado.');
  return [a, b];
}

function assertDuplicatePair(db, a, b) {
  const days = Math.abs((Date.parse(b.date) - Date.parse(a.date)) / 86400000);
  const key = merchantKey(a.description);
  if (a.account_id !== b.account_id || a.amount !== b.amount || days > 3 || !key || key !== merchantKey(b.description)) {
    throw createHttpError(400, 'Estes movimentos já não parecem duplicados. Atualiza a lista.');
  }
  // Mesma regra da listagem: rotina repetida (ex.: Tmp) em datas diferentes,
  // ou mesmo dia sem descrição exata, não é duplicado sem hash igual.
  const occurrences = db.prepare('SELECT description FROM transactions WHERE account_id = ? AND amount = ?')
    .all(a.account_id, a.amount)
    .filter((row) => merchantKey(row.description) === key).length;
  const exact = normalizeText(a.description) === normalizeText(b.description);
  const sameHash = Boolean(a.external_hash) && a.external_hash === b.external_hash;
  if (isFalseDuplicatePair({ days, exact, sameHash, routine: occurrences >= ROUTINE_MIN_OCCURRENCES })) {
    throw createHttpError(400, 'Estes movimentos já não parecem duplicados. Atualiza a lista.');
  }
}

export function dismissDuplicate(payload = {}) {
  const db = getDatabase();
  ensureReviewTables(db);
  const rawPairs = Array.isArray(payload.pairs) && payload.pairs.length
    ? payload.pairs
    : [payload.transaction_ids];
  if (rawPairs.length > 200) throw createHttpError(400, 'Máximo de 200 itens por lote.');
  const pairs = [];
  const seen = new Set();
  for (const raw of rawPairs) {
    const [a, b] = loadPair(db, raw?.[0], raw?.[1]);
    assertDuplicatePair(db, a, b);
    const pair = a.id < b.id ? [a.id, b.id] : [b.id, a.id];
    const key = pair.join(':');
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push(pair);
  }
  if (!pairs.length) throw createHttpError(400, 'Seleciona pelo menos um duplicado.');
  return db.transaction(() => {
    const insert = db.prepare('INSERT OR IGNORE INTO duplicate_dismissals (transaction_a_id, transaction_b_id) VALUES (?, ?)');
    for (const [lo, hi] of pairs) insert.run(lo, hi);
    const audit = db.prepare("INSERT INTO audit_log (action, entity, details) VALUES ('DUPLICATE_DISMISSED', 'transaction', ?)")
      .run(JSON.stringify({ transaction_ids: pairs[0], pairs }));
    return { dismissed: pairs.length, batch_id: Number(audit.lastInsertRowid) };
  })();
}

export function resolveDuplicates(payload = {}) {
  if (Array.isArray(payload.items) && payload.items.length > 200) {
    throw createHttpError(400, 'Máximo de 200 itens por lote.');
  }
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (!items.length) throw createHttpError(400, 'Seleciona pelo menos um duplicado.');
  const db = getDatabase();
  ensureReviewTables(db);
  return db.transaction(() => {
    const snapshot = [];
    const seenDelete = new Set();
    for (const item of items) {
      const keepId = Number(item.keep_id);
      const deleteId = Number(item.delete_id);
      if (!keepId || !deleteId || keepId === deleteId || seenDelete.has(deleteId)) {
        throw createHttpError(400, 'Par de duplicados inválido.');
      }
      seenDelete.add(deleteId);
      const [keep, del] = loadPair(db, keepId, deleteId);
      assertDuplicatePair(db, keep, del);
      snapshot.push({
        ...del,
        tag_ids: db.prepare('SELECT tag_id FROM transaction_tags WHERE transaction_id = ?').all(del.id).map((r) => r.tag_id),
        keep_id: keep.id
      });
    }
    const refs = snapshotTransactionRefs(db, snapshot.map((item) => item.id));
    for (const item of snapshot) item.refs = refs.filter((ref) => ref.transaction_id === item.id);
    for (const item of snapshot) db.prepare('DELETE FROM transactions WHERE id = ?').run(item.id);
    const audit = db.prepare("INSERT INTO audit_log (action, entity, details) VALUES ('DUPLICATE_DELETE', 'transaction', ?)")
      .run(JSON.stringify({ snapshot }));
    return { deleted: snapshot.length, batch_id: Number(audit.lastInsertRowid) };
  })();
}

export function undoDuplicateAction(batchId) {
  const db = getDatabase();
  ensureReviewTables(db);
  const entry = db.prepare('SELECT * FROM audit_log WHERE id = ?').get(Number(batchId));
  if (!entry || entry.undone_at || !['DUPLICATE_DELETE', 'DUPLICATE_DISMISSED', 'RECURRING_DISMISSED', 'RECURRING_CREATED'].includes(entry.action)) {
    throw createHttpError(400, 'Esta ação não pode ser desfeita.');
  }
  const details = JSON.parse(entry.details || '{}');
  return db.transaction(() => {
    if (entry.action === 'DUPLICATE_DISMISSED') {
      const pairs = Array.isArray(details.pairs) && details.pairs.length
        ? details.pairs : [details.transaction_ids || []];
      const remove = db.prepare('DELETE FROM duplicate_dismissals WHERE transaction_a_id = ? AND transaction_b_id = ?');
      for (const [lo, hi] of pairs) if (lo && hi) remove.run(lo, hi);
    } else if (entry.action === 'RECURRING_DISMISSED') {
      db.prepare('DELETE FROM recurring_dismissals WHERE keyword = ?').run(details.keyword);
    } else if (entry.action === 'RECURRING_CREATED') {
      db.prepare('DELETE FROM recurring_payments WHERE id = ?').run(details.recurring_id);
    } else {
      for (const item of details.snapshot || []) {
        if (db.prepare('SELECT id FROM transactions WHERE id = ?').get(item.id)) continue;
        const linkedId = item.linked_transaction_id
          && db.prepare('SELECT id FROM transactions WHERE id = ?').get(item.linked_transaction_id)
          ? item.linked_transaction_id : null;
        db.prepare(`INSERT INTO transactions
          (id, account_id, category_id, person_id, date, amount, description, notes, type, linked_transaction_id, external_hash, source, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`)
          .run(item.id, item.account_id, item.category_id, item.person_id, item.date, item.amount,
            item.description, item.notes, item.type, linkedId, item.external_hash,
            item.source || 'MANUAL', item.created_at || null);
        for (const tagId of item.tag_ids || []) {
          db.prepare('INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)').run(item.id, tagId);
        }
        restoreTransactionRefs(db, item.refs);
      }
    }
    db.prepare("UPDATE audit_log SET undone_at = datetime('now') WHERE id = ?").run(entry.id);
    return { undone: true, batch_id: entry.id };
  })();
}

function nextDueDate(lastDate, periodicity) {
  const date = new Date(`${lastDate}T00:00:00Z`);
  if (periodicity === 'WEEKLY') {
    date.setUTCDate(date.getUTCDate() + 7);
    return date.toISOString().slice(0, 10);
  }
  const months = periodicity === 'QUARTERLY' ? 3 : periodicity === 'YEARLY' ? 12 : 1;
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString().slice(0, 10);
}

export function dismissRecurring(payload = {}) {
  const keyword = normalizeText(payload.keyword);
  if (keyword.length < 3) throw createHttpError(400, 'Candidato inválido.');
  const db = getDatabase();
  ensureReviewTables(db);
  return db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO recurring_dismissals (keyword) VALUES (?)').run(keyword);
    const audit = db.prepare("INSERT INTO audit_log (action, entity, details) VALUES ('RECURRING_DISMISSED', 'recurring_payment', ?)")
      .run(JSON.stringify({ keyword }));
    return { dismissed: true, batch_id: Number(audit.lastInsertRowid) };
  })();
}

export function createRecurringFromCandidate(payload = {}) {
  const db = getDatabase();
  ensureReviewTables(db);
  const keyword = normalizeText(payload.keyword);
  if (keyword.length < 3) throw createHttpError(400, 'Candidato inválido.');
  const transactions = loadTransactions(db);
  const candidate = findRecurringCandidates(db, transactions).find((c) => c.keyword === keyword);
  if (!candidate) throw createHttpError(409, 'Este candidato já não existe ou já foi criado. Atualiza a lista.');
  const existing = db.prepare('SELECT * FROM recurring_payments WHERE is_active = 1').all()
    .find((r) => normalizeText(`${r.name} ${r.match_keywords || ''}`).includes(keyword));
  if (existing) return { created: false, recurring_id: existing.id, already_exists: true };
  return db.transaction(() => {
    const result = db.prepare(`INSERT INTO recurring_payments
      (name, amount, periodicity, interval_count, next_due_date, account_id, category_id, person_id, match_keywords, is_active)
      VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, 1)`)
      .run(candidate.description.slice(0, 120), candidate.amount, candidate.periodicity,
        nextDueDate(candidate.last_date, candidate.periodicity),
        candidate.account_id || null, candidate.category_id || null, candidate.person_id || null, keyword);
    const recurringId = Number(result.lastInsertRowid);
    const audit = db.prepare("INSERT INTO audit_log (action, entity, entity_id, details) VALUES ('RECURRING_CREATED', 'recurring_payment', ?, ?)")
      .run(recurringId, JSON.stringify({ recurring_id: recurringId, keyword }));
    return { created: true, recurring_id: recurringId, batch_id: Number(audit.lastInsertRowid) };
  })();
}
