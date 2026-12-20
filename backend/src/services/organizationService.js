// Imports
import { getDatabase } from '../db/database.js';
import * as ruleService from './ruleService.js';
import { matchPortugueseEntitySpec } from './automationService.js';
import { createHttpError } from '../utils/validation.js';

// Variables
const SUBSCRIPTION_KEYWORDS = ['SPOTIFY', 'NETFLIX', 'YOUTUBE', 'APPLE', 'GOOGLE', 'MICROSOFT', 'AMAZON PRIME', 'HBO', 'DISNEY', 'NOS', 'MEO', 'VODAFONE'];
const NOISE_WORDS = new Set(['TRF', 'TRANSFERENCIA', 'COMPRA', 'PAGAMENTO', 'PAG', 'MB', 'WAY', 'DEBITO', 'CREDITO', 'CARTAO', 'POS', 'DD', 'REF', 'EUR']);

// --- Text helpers ---
export function normalizeText(text) {
  return String(text || '').toUpperCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

export function merchantKey(description) {
  const words = normalizeText(description).split(' ')
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !NOISE_WORDS.has(w));
  return words.slice(0, 3).join(' ');
}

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
  return db.prepare(`SELECT id, account_id, category_id, person_id, date, amount, description, type
    FROM transactions ORDER BY date DESC, id DESC`).all();
}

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

function findDuplicates(transactions) {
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
          duplicates.push({
            transaction_ids: [sorted[i].id, sorted[j].id], amount: sorted[i].amount,
            dates: [sorted[i].date, sorted[j].date], description: sorted[i].description,
            confidence: days === 0 ? 0.95 : 0.85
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
    if (group.length < 3 || existing.some((e) => e.includes(key))) continue;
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
    duplicates: findDuplicates(transactions),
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
