// Imports
import { getDatabase } from '../db/database.js';
import * as ruleService from './ruleService.js';
import { matchPortugueseEntitySpec } from './automationService.js';
import { createHttpError } from '../utils/validation.js';
import { normalizeText, merchantKey, descriptionKind } from '../utils/merchant.js';

export { normalizeText, merchantKey, descriptionKind };

// Variables
const SUBSCRIPTION_KEYWORDS = ['SPOTIFY', 'NETFLIX', 'YOUTUBE', 'APPLE', 'GOOGLE', 'MICROSOFT', 'AMAZON PRIME', 'HBO', 'DISNEY', 'NOS', 'MEO', 'VODAFONE'];

// --- Text helpers ---

function topEntry(counts) {
  let best = null;
  for (const [id, count] of counts) if (!best || count > best.count) best = { id, count };
  return best;
}

function confidenceFromHistory(best, total) {
  if (!best || total === 0) return 0;
  const share = best.count / total;
  return Math.round(Math.min(0.98, 0.45 + share * 0.4 + Math.min(best.count, 5) * 0.03) * 100) / 100;
}

// --- Data loading ---
function loadTransactions(db) {
  return db.prepare(`SELECT t.id, t.account_id, t.category_id, t.person_id, t.date, t.amount,
      t.description, t.notes, t.type, t.source, t.external_hash,
      a.name AS account_name, c.name AS category_name, p.name AS person_name
    FROM transactions t
    LEFT JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN people p ON p.id = t.person_id
    ORDER BY t.date DESC, t.id DESC`).all();
}

function ensureReviewTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS duplicate_dismissals (
      transaction_a_id INTEGER NOT NULL, transaction_b_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (transaction_a_id, transaction_b_id),
      CHECK (transaction_a_id < transaction_b_id));
    CREATE TABLE IF NOT EXISTS recurring_dismissals (
      keyword TEXT PRIMARY KEY,
      created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
}

function pairKey(a, b) { return a < b ? `${a}:${b}` : `${b}:${a}`; }

function loadTagsByTransaction(db) {
  const map = new Map();
  for (const row of db.prepare('SELECT transaction_id, tag_id FROM transaction_tags').all()) {
    if (!map.has(row.transaction_id)) map.set(row.transaction_id, []);
    map.get(row.transaction_id).push(row.tag_id);
  }
  return map;
}

function buildHistory(transactions, tagsByTx) {
  const history = new Map();
  for (const tx of transactions) {
    const key = merchantKey(tx.description);
    tx.merchant_key = key;
    if (!key) continue;
    if (!history.has(key)) history.set(key, { total: 0, categories: new Map(), people: new Map(), tags: new Map() });
    const entry = history.get(key);
    if (tx.category_id) { entry.total += 1; entry.categories.set(tx.category_id, (entry.categories.get(tx.category_id) || 0) + 1); }
    if (tx.person_id) entry.people.set(tx.person_id, (entry.people.get(tx.person_id) || 0) + 1);
    for (const tagId of tagsByTx.get(tx.id) || []) entry.tags.set(tagId, (entry.tags.get(tagId) || 0) + 1);
  }
  return history;
}

// --- Suggestions ---
function suggestForTransaction(tx, ctx) {
  const reasons = [];
  let categoryId = tx.category_id || null;
  let personId = tx.person_id || null;
  const tagIds = new Set(ctx.tagsByTx.get(tx.id) || []);
  let confidence = 0;

  const rule = ctx.matchRule(tx.description, tx.account_id);
  if (rule.category_id || rule.person_id || rule.tag_ids.length) {
    categoryId = categoryId || rule.category_id;
    personId = personId || rule.person_id;
    rule.tag_ids.forEach((id) => tagIds.add(id));
    confidence = Math.max(confidence, 1);
    reasons.push('RULE');
  }

  const key = tx.merchant_key ?? merchantKey(tx.description);
  const hist = ctx.history.get(key);
  if (hist) {
    const bestCat = topEntry(hist.categories);
    if (!categoryId && bestCat) {
      categoryId = bestCat.id;
      confidence = Math.max(confidence, confidenceFromHistory(bestCat, hist.total));
      reasons.push('HISTORY');
    }
    const bestPerson = topEntry(hist.people);
    if (!personId && bestPerson) {
      personId = bestPerson.id;
      confidence = Math.max(confidence, confidenceFromHistory(bestPerson, Math.max(hist.total, bestPerson.count)));
      reasons.push('HISTORY');
    }
    for (const [tagId, count] of hist.tags) {
      if (count >= 2 && !tagIds.has(tagId)) { tagIds.add(tagId); reasons.push('TAG_HISTORY'); confidence = Math.max(confidence, 0.75); }
    }
  }

  if (!categoryId && tx.type === 'EXPENSE') {
    const spec = matchPortugueseEntitySpec(normalizeText(tx.description));
    if (spec) {
      const names = [spec.preferredName, ...spec.aliases].map(normalizeText);
      const category = names.map((name) => ctx.categoriesByNormalizedName.get(name)).find(Boolean);
      if (category) { categoryId = category.id; confidence = Math.max(confidence, 0.8); reasons.push('KNOWN_ENTITY'); }
    }
  }

  if (!personId) {
    const normalized = normalizeText(tx.description);
    const person = ctx.peopleWithKeywords.find((p) => p.keywords.some((k) => normalized.includes(k)));
    if (person) { personId = person.id; confidence = Math.max(confidence, 0.85); reasons.push('PERSON_KEYWORD'); }
  }

  const kind = descriptionKind(tx.description);
  if (kind === 'CASH_WITHDRAWAL' && !categoryId && tx.type === 'EXPENSE') {
    const category = ['LEVANTAMENTO', 'LEVANTAMENTOS', 'DINHEIRO', 'ATM', 'CASH']
      .map((name) => ctx.categoriesByNormalizedName.get(name)).find(Boolean);
    if (category) { categoryId = category.id; confidence = Math.max(confidence, 0.9); reasons.push('CASH_WITHDRAWAL'); }
  }
  if (kind === 'TRANSFER_TEXT' && personId) reasons.push('TRANSFER_TEXT');

  if (normalizeText(tx.description).includes('MB WAY') || normalizeText(tx.description).includes('MBWAY')) {
    const mbway = ctx.mbwayTag;
    if (mbway && !tagIds.has(mbway.id)) { tagIds.add(mbway.id); confidence = Math.max(confidence, 0.9); reasons.push('MBWAY'); }
  }

  const changed = categoryId !== tx.category_id || personId !== tx.person_id ||
    [...tagIds].some((id) => !(ctx.tagsByTx.get(tx.id) || []).includes(id));
  if (!changed) return null;
  return {
    transaction_id: tx.id, date: tx.date, amount: tx.amount, description: tx.description,
    keyword: key, category_id: categoryId, category_name: ctx.categories.get(categoryId)?.name || null,
    person_id: personId, person_name: ctx.peopleById.get(personId)?.name || null,
    tag_ids: [...tagIds], tag_names: [...tagIds].map((id) => ctx.tagsById.get(id)?.name).filter(Boolean),
    confidence, reasons: [...new Set(reasons)]
  };
}

function duplicateView(tx) {
  return {
    id: tx.id, date: tx.date, amount: tx.amount, description: tx.description,
    account_id: tx.account_id, account_name: tx.account_name || null,
    category_name: tx.category_name || null, person_name: tx.person_name || null,
    type: tx.type, source: tx.source || null, notes: tx.notes || null
  };
}

function findDuplicates(transactions, dismissed = new Set()) {
  const groups = new Map();
  for (const tx of transactions) {
    const key = `${tx.account_id}:${tx.amount}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tx);
  }
  const duplicates = [];
  for (const group of groups.values()) {
    const sorted = [...group].sort((a, b) => a.date.localeCompare(b.date));
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        const days = Math.abs((Date.parse(sorted[j].date) - Date.parse(sorted[i].date)) / 86400000);
        if (days > 3) break;
        if (merchantKey(sorted[i].description) && merchantKey(sorted[i].description) === merchantKey(sorted[j].description)) {
          if (dismissed.has(pairKey(sorted[i].id, sorted[j].id))) continue;
          const exact = normalizeText(sorted[i].description) === normalizeText(sorted[j].description);
          const sameHash = Boolean(sorted[i].external_hash) && sorted[i].external_hash === sorted[j].external_hash;
          duplicates.push({
            transaction_ids: [sorted[i].id, sorted[j].id], amount: sorted[i].amount,
            dates: [sorted[i].date, sorted[j].date], description: sorted[i].description,
            days_apart: days, exact_description: exact,
            transactions: [duplicateView(sorted[i]), duplicateView(sorted[j])],
            confidence: sameHash ? 0.99 : (days === 0 && exact ? 0.98 : days === 0 ? 0.95 : 0.85)
          });
        }
      }
    }
  }
  return duplicates.slice(0, 50);
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function periodicityFor(days) {
  if (days >= 5 && days <= 9) return 'WEEKLY';
  if (days >= 25 && days <= 35) return 'MONTHLY';
  if (days >= 80 && days <= 100) return 'QUARTERLY';
  if (days >= 330 && days <= 400) return 'YEARLY';
  return null;
}

function findRecurringCandidates(db, transactions) {
  ensureReviewTables(db);
  const dismissed = new Set(db.prepare('SELECT keyword FROM recurring_dismissals').all().map((r) => r.keyword));
  const existing = db.prepare('SELECT name, match_keywords FROM recurring_payments WHERE is_active = 1').all()
    .map((r) => normalizeText(`${r.name} ${r.match_keywords || ''}`));
  const groups = new Map();
  for (const tx of transactions.filter((t) => t.amount < 0)) {
    const key = merchantKey(tx.description);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tx);
  }
  const candidates = [];
  for (const [key, group] of groups) {
    if (group.length < 3 || dismissed.has(key) || existing.some((e) => e.includes(key))) continue;
    const sorted = [...group].sort((a, b) => a.date.localeCompare(b.date));
    const intervals = [];
    for (let i = 1; i < sorted.length; i += 1) intervals.push((Date.parse(sorted[i].date) - Date.parse(sorted[i - 1].date)) / 86400000);
    const periodicity = periodicityFor(median(intervals));
    if (!periodicity) continue;
    const amounts = sorted.map((t) => t.amount);
    const typical = median(amounts);
    const stable = amounts.filter((a) => Math.abs(a - typical) <= Math.max(100, Math.abs(typical) * 0.2)).length;
    if (stable / amounts.length < 0.66) continue;
    candidates.push({
      keyword: key, description: sorted.at(-1).description, count: group.length,
      amount: typical, periodicity, last_date: sorted.at(-1).date,
      account_id: sorted.at(-1).account_id, category_id: sorted.at(-1).category_id,
      person_id: sorted.at(-1).person_id,
      transactions: sorted.slice(-12).reverse().map(duplicateView),
      is_subscription: SUBSCRIPTION_KEYWORDS.some((k) => key.includes(k)),
      confidence: Math.round(Math.min(0.95, 0.6 + group.length * 0.05 + (stable / amounts.length) * 0.2) * 100) / 100
    });
  }
  return candidates.sort((a, b) => b.confidence - a.confidence).slice(0, 50);
}

function computeAllSuggestions() {
  const db = getDatabase();
  const transactions = loadTransactions(db);
  const tagsByTx = loadTagsByTransaction(db);
  const categories = new Map(db.prepare('SELECT * FROM categories').all().map((c) => [c.id, c]));
  const people = db.prepare('SELECT * FROM people').all();
  const tags = db.prepare('SELECT * FROM tags').all();
  const ctx = {
    tagsByTx, categories, people, tags,
    matchRule: ruleService.createRuleMatcher(),
    categoriesByNormalizedName: new Map([...categories.values()].map((c) => [normalizeText(c.name), c])),
    peopleWithKeywords: people.map((p) => ({
      ...p,
      keywords: (p.match_keywords || p.name).split(',').map(normalizeText).filter((k) => k.length >= 3)
    })),
    mbwayTag: tags.find((t) => normalizeText(t.name) === 'MBWAY') || null,
    peopleById: new Map(people.map((p) => [p.id, p])),
    tagsById: new Map(tags.map((t) => [t.id, t])),
    history: buildHistory(transactions, tagsByTx)
  };
  const allSuggestions = transactions
    .map((tx) => suggestForTransaction(tx, ctx)).filter(Boolean)
    .sort((a, b) => b.confidence - a.confidence);
  return { db, transactions, allSuggestions };
}

export function countOrganizationSuggestions() {
  return computeAllSuggestions().allSuggestions.length;
}

export function getOrganizationSuggestions(limit = 200) {
  const { db, transactions, allSuggestions } = computeAllSuggestions();
  const suggestions = allSuggestions.slice(0, Math.min(Math.max(limit, 1), 500));
  return {
    suggestions,
    total_suggestions: allSuggestions.length,
    selectable_suggestions: allSuggestions.filter((s) => s.confidence >= 0.8).length,
    duplicates: findDuplicates(transactions, dismissedDuplicatePairs(db)),
    recurring_candidates: findRecurringCandidates(db, transactions)
  };
}

// --- Apply / learn / undo ---
function assertExists(db, table, id, message) {
  if (id !== null && id !== undefined && !db.prepare(`SELECT id FROM ${table} WHERE id = ?`).get(id)) {
    throw createHttpError(400, message);
  }
}

function learnRule(db, item, learned) {
  const keyword = String(item.keyword || '').trim();
  if (keyword.length < 3 || (!item.category_id && !item.person_id && !(item.tag_ids || []).length)) return;
  const existing = db.prepare('SELECT * FROM categorization_rules WHERE LOWER(keyword) = LOWER(?)').get(keyword);
  if (existing) {
    const previousTags = db.prepare('SELECT tag_id FROM categorization_rule_tags WHERE rule_id = ?').all(existing.id).map((r) => r.tag_id);
    learned.push({ rule_id: existing.id, previous: { ...existing, tag_ids: previousTags } });
    db.prepare('UPDATE categorization_rules SET category_id = COALESCE(?, category_id), person_id = COALESCE(?, person_id), is_active = 1 WHERE id = ?')
      .run(item.category_id || null, item.person_id || null, existing.id);
    for (const tagId of item.tag_ids || []) {
      db.prepare('INSERT OR IGNORE INTO categorization_rule_tags (rule_id, tag_id) VALUES (?, ?)').run(existing.id, tagId);
    }
  } else {
    const result = db.prepare(`INSERT INTO categorization_rules
      (keyword, match_type, category_id, person_id, priority, is_active) VALUES (?, 'CONTAINS', ?, ?, 5, 1)`)
      .run(keyword, item.category_id || null, item.person_id || null);
    const ruleId = Number(result.lastInsertRowid);
    for (const tagId of item.tag_ids || []) {
      db.prepare('INSERT OR IGNORE INTO categorization_rule_tags (rule_id, tag_id) VALUES (?, ?)').run(ruleId, tagId);
    }
    learned.push({ rule_id: ruleId, previous: null });
  }
}

export function applyOrganizationSuggestions(payload = {}) {
  let items = Array.isArray(payload.items) ? payload.items.slice(0, 500) : [];
  if (payload.apply_all) {
    const excluded = new Set((payload.excluded_ids || []).map(Number));
    const minConfidence = Math.min(Math.max(Number(payload.min_confidence) || 0.8, 0), 1);
    items = computeAllSuggestions().allSuggestions
      .filter((s) => s.confidence >= minConfidence && !excluded.has(s.transaction_id));
    if (items.length > 5000) throw createHttpError(400, 'Demasiadas sugestões para um lote. Aplica em lotes menores.');
    if (payload.expected_total !== undefined && Number(payload.expected_total) !== items.length) {
      throw createHttpError(409, 'As sugestões mudaram entretanto. Atualiza a lista e tenta outra vez.');
    }
  }
  if (items.length === 0) throw createHttpError(400, 'Seleciona pelo menos uma sugestão.');
  const db = getDatabase();
  return db.transaction(() => {
    const snapshot = [];
    const learned = [];
    for (const item of items) {
      const tx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(Number(item.transaction_id));
      if (!tx) throw createHttpError(404, 'Movimento não encontrado.');
      assertExists(db, 'categories', item.category_id, 'A categoria indicada não existe.');
      assertExists(db, 'people', item.person_id, 'O perfil (Pessoa/Entidade) indicado não existe.');
      const tagIds = [...new Set((item.tag_ids || []).map(Number).filter(Boolean))];
      tagIds.forEach((id) => assertExists(db, 'tags', id, 'A tag indicada não existe.'));
      snapshot.push({
        transaction_id: tx.id, category_id: tx.category_id, person_id: tx.person_id,
        tag_ids: db.prepare('SELECT tag_id FROM transaction_tags WHERE transaction_id = ?').all(tx.id).map((r) => r.tag_id)
      });
      db.prepare('UPDATE transactions SET category_id = COALESCE(?, category_id), person_id = COALESCE(?, person_id) WHERE id = ?')
        .run(item.category_id || null, item.person_id || null, tx.id);
      for (const tagId of tagIds) {
        db.prepare('INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)').run(tx.id, tagId);
      }
      if (payload.learn) learnRule(db, { ...item, tag_ids: tagIds }, learned);
    }
    const audit = db.prepare("INSERT INTO audit_log (action, entity, details) VALUES ('ORGANIZATION_BATCH', 'transaction', ?)")
      .run(JSON.stringify({ snapshot, learned }));
    return { applied: items.length, batch_id: Number(audit.lastInsertRowid), learned_rules: learned.length };
  })();
}

export function undoOrganizationBatch(batchId) {
  const db = getDatabase();
  const entry = db.prepare('SELECT * FROM audit_log WHERE id = ?').get(Number(batchId));
  if (!entry || entry.action !== 'ORGANIZATION_BATCH' || entry.undone_at) {
    throw createHttpError(400, 'Esta ação não pode ser desfeita.');
  }
  const { snapshot = [], learned = [] } = JSON.parse(entry.details || '{}');
  return db.transaction(() => {
    for (const item of snapshot) {
      db.prepare('UPDATE transactions SET category_id = ?, person_id = ? WHERE id = ?')
        .run(item.category_id, item.person_id, item.transaction_id);
      db.prepare('DELETE FROM transaction_tags WHERE transaction_id = ?').run(item.transaction_id);
      for (const tagId of item.tag_ids || []) {
        db.prepare('INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)').run(item.transaction_id, tagId);
      }
    }
    for (const item of [...learned].reverse()) {
      if (!item.previous) {
        db.prepare('DELETE FROM categorization_rules WHERE id = ?').run(item.rule_id);
      } else {
        db.prepare('UPDATE categorization_rules SET category_id = ?, person_id = ?, is_active = ? WHERE id = ?')
          .run(item.previous.category_id, item.previous.person_id, item.previous.is_active, item.rule_id);
        db.prepare('DELETE FROM categorization_rule_tags WHERE rule_id = ?').run(item.rule_id);
        for (const tagId of item.previous.tag_ids || []) {
          db.prepare('INSERT OR IGNORE INTO categorization_rule_tags (rule_id, tag_id) VALUES (?, ?)').run(item.rule_id, tagId);
        }
      }
    }
    db.prepare("UPDATE audit_log SET undone_at = datetime('now') WHERE id = ?").run(entry.id);
    return { undone: snapshot.length, batch_id: entry.id };
  })();
}

// --- Duplicate / recurring review (nunca apagar automático) ---
function dismissedDuplicatePairs(db) {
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

function assertDuplicatePair(a, b) {
  const days = Math.abs((Date.parse(b.date) - Date.parse(a.date)) / 86400000);
  const key = merchantKey(a.description);
  if (a.account_id !== b.account_id || a.amount !== b.amount || days > 3 || !key || key !== merchantKey(b.description)) {
    throw createHttpError(400, 'Estes movimentos já não parecem duplicados. Atualiza a lista.');
  }
}

export function dismissDuplicate(payload = {}) {
  const db = getDatabase();
  ensureReviewTables(db);
  const [a, b] = loadPair(db, payload.transaction_ids?.[0], payload.transaction_ids?.[1]);
  assertDuplicatePair(a, b);
  const [lo, hi] = a.id < b.id ? [a.id, b.id] : [b.id, a.id];
  return db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO duplicate_dismissals (transaction_a_id, transaction_b_id) VALUES (?, ?)').run(lo, hi);
    const audit = db.prepare("INSERT INTO audit_log (action, entity, details) VALUES ('DUPLICATE_DISMISSED', 'transaction', ?)")
      .run(JSON.stringify({ transaction_ids: [lo, hi] }));
    return { dismissed: true, batch_id: Number(audit.lastInsertRowid) };
  })();
}

export function resolveDuplicates(payload = {}) {
  const items = Array.isArray(payload.items) ? payload.items.slice(0, 200) : [];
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
      assertDuplicatePair(keep, del);
      snapshot.push({
        ...del,
        tag_ids: db.prepare('SELECT tag_id FROM transaction_tags WHERE transaction_id = ?').all(del.id).map((r) => r.tag_id),
        keep_id: keep.id
      });
    }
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
      const [lo, hi] = details.transaction_ids || [];
      db.prepare('DELETE FROM duplicate_dismissals WHERE transaction_a_id = ? AND transaction_b_id = ?').run(lo, hi);
    } else if (entry.action === 'RECURRING_DISMISSED') {
      db.prepare('DELETE FROM recurring_dismissals WHERE keyword = ?').run(details.keyword);
    } else if (entry.action === 'RECURRING_CREATED') {
      db.prepare('DELETE FROM recurring_payments WHERE id = ?').run(details.recurring_id);
    } else {
      for (const item of details.snapshot || []) {
        if (db.prepare('SELECT id FROM transactions WHERE id = ?').get(item.id)) continue;
        db.prepare(`INSERT INTO transactions
          (id, account_id, category_id, person_id, date, amount, description, notes, type, linked_transaction_id, external_hash, source, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`)
          .run(item.id, item.account_id, item.category_id, item.person_id, item.date, item.amount,
            item.description, item.notes, item.type, item.linked_transaction_id, item.external_hash,
            item.source || 'MANUAL', item.created_at || null);
        for (const tagId of item.tag_ids || []) {
          db.prepare('INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)').run(item.id, tagId);
        }
      }
    }
    db.prepare("UPDATE audit_log SET undone_at = datetime('now') WHERE id = ?").run(entry.id);
    return { undone: true, batch_id: entry.id };
  })();
}

function nextDueDate(lastDate, periodicity) {
  const date = new Date(`${lastDate}T00:00:00Z`);
  if (periodicity === 'WEEKLY') date.setUTCDate(date.getUTCDate() + 7);
  else if (periodicity === 'QUARTERLY') date.setUTCMonth(date.getUTCMonth() + 3);
  else if (periodicity === 'YEARLY') date.setUTCFullYear(date.getUTCFullYear() + 1);
  else date.setUTCMonth(date.getUTCMonth() + 1);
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
