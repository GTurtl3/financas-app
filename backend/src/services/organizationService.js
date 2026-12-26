// Imports
import { getDatabase } from '../db/database.js';
import * as ruleService from './ruleService.js';
import { matchPortugueseEntitySpec, resolveSemanticCategoryId } from './automationService.js';
import { createHttpError } from '../utils/validation.js';
import { normalizeText, merchantKey, descriptionKind } from '../utils/merchant.js';
import { nameSimilarity, nameTokens } from '../utils/nameMatch.js';
import { restoreTransactionRefs, snapshotTransactionRefs } from '../utils/transactionRefs.js';
import { assertUndoNoConflict, captureAfterState } from './auditSnapshot.js';
import * as transactionService from './transactionService.js';
import * as quarantineRepo from '../repositories/quarantineRepository.js';
import { isUncategorizedTransferLike } from '../utils/transferLike.js';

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
  const raw = Math.min(0.98, 0.45 + share * 0.4 + Math.min(best.count, 5) * 0.03);
  // Poucos exemplos não chegam ao limiar de aplicar-todas (>=0,80).
  const capped = best.count < 3 ? Math.min(raw, 0.79) : raw;
  return Math.round(capped * 100) / 100;
}

// --- Data loading ---
function loadTransactions(db) {
  return db.prepare(`SELECT t.id, t.account_id, t.category_id, t.person_id, t.date, t.amount,
      t.description, t.notes, t.type, t.source, t.external_hash, t.is_locked,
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
// Categoria de despesa nunca vai para movimento positivo (reembolso/anulação
// de COMPRA) nem categoria de entrada para movimento negativo.
function categoryFitsAmount(category, tx) {
  if (!category) return false;
  if (category.type === 'BOTH') return true;
  if (tx.amount < 0) return category.type === 'EXPENSE';
  if (tx.amount > 0) return category.type === 'INCOME';
  return category.type === tx.type;
}

function suggestForTransaction(tx, ctx) {
  const reasons = [];
  let categoryId = tx.category_id || null;
  let personId = tx.person_id || null;
  const tagIds = new Set(ctx.tagsByTx.get(tx.id) || []);
  let confidence = 0;

  const rule = ctx.matchRule(tx.description, tx.account_id);
  const ruleCategoryId = categoryFitsAmount(ctx.categories.get(rule.category_id), tx) ? rule.category_id : null;
  if (ruleCategoryId || rule.person_id || rule.tag_ids.length) {
    categoryId = categoryId || ruleCategoryId;
    personId = personId || rule.person_id;
    rule.tag_ids.forEach((id) => tagIds.add(id));
    confidence = Math.max(confidence, 1);
    reasons.push('RULE');
  }

  const key = tx.merchant_key ?? merchantKey(tx.description);
  const hist = ctx.history.get(key);
  let historyBest = null;
  let historyAmbiguous = false;
  if (hist) {
    const rankedCats = [...hist.categories.entries()]
      .filter(([id]) => categoryFitsAmount(ctx.categories.get(id), tx))
      .map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count);
    const bestCat = rankedCats[0] || null;
    historyBest = bestCat;
    historyAmbiguous = Boolean(rankedCats[1]
      && (bestCat.count - rankedCats[1].count) / Math.max(hist.total, 1) < 0.2);
    if (!categoryId && bestCat) {
      categoryId = bestCat.id;
      const historyConfidence = confidenceFromHistory(bestCat, hist.total);
      // Categoria é o campo principal: não herda 100% de regra só-tag/pessoa.
      confidence = confidence > 0 ? Math.min(confidence, Math.max(historyConfidence, 0.5)) : historyConfidence;
      if (reasons.includes('RULE') && !ruleCategoryId) confidence = historyConfidence;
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

  if (tx.amount < 0 && tx.type === 'EXPENSE') {
    const normalized = normalizeText(tx.description);
    const spec = matchPortugueseEntitySpec(tx.description);
    // BK+loja é inequívoco: vence histórico errado (ex.: Transportes).
    const burgerKing = /\bBK\d{3,}\b/.test(normalized);
    if (spec) {
      const resolvedId = resolveSemanticCategoryId(spec.semanticKey, ctx.categoryList);
      const resolved = resolvedId ? ctx.categories.get(resolvedId) : null;
      const category = resolved && categoryFitsAmount(resolved, tx) ? resolved : null;
      if (category && category.id !== categoryId && (!categoryId || burgerKing)) {
        categoryId = category.id;
        confidence = Math.max(confidence, burgerKing ? 0.92 : spec.confidence / 100);
        reasons.push('KNOWN_ENTITY');
      } else if (category && category.id === categoryId && historyBest?.count >= 2
        && !historyAmbiguous && historyBest.count / Math.max(hist?.total || 1, 1) >= 0.8) {
        // Comerciante conhecido + histórico consistente a concordar:
        // evidência combinada chega ao limiar de automação segura.
        confidence = Math.max(confidence, 0.96);
        reasons.push('KNOWN_ENTITY');
      }
    }
  }

  if (!personId) {
    const normalized = normalizeText(tx.description);
    const person = ctx.peopleWithKeywords.find((p) => p.keywords.some((k) => normalized.includes(k)));
    if (person) { personId = person.id; confidence = Math.max(confidence, 0.85); reasons.push('PERSON_KEYWORD'); }
  }

  if (!personId && key) {
    // Nome parecido/parcial: provável >=0,92; médio fica <0,80 para nunca
    // entrar no aplicar-todas sem confirmação manual do utilizador.
    const match = fuzzyPersonMatch(ctx, key);
    if (match) {
      personId = match.person.id;
      confidence = Math.max(confidence, match.confidence);
      reasons.push(match.score >= 0.92 ? 'NAME_SIMILAR' : 'NAME_PARTIAL');
    }
  }

  const kind = descriptionKind(tx.description);
  if (kind === 'CASH_WITHDRAWAL' && !categoryId && tx.type === 'EXPENSE' && tx.amount < 0) {
    const cashId = resolveSemanticCategoryId('CASH_ATM', ctx.categoryList);
    const category = cashId ? ctx.categories.get(cashId) : null;
    if (category) { categoryId = category.id; confidence = Math.max(confidence, 0.9); reasons.push('CASH_WITHDRAWAL'); }
  }
  if (kind === 'TRANSFER_TEXT' && personId) reasons.push('TRANSFER_TEXT');

  if (normalizeText(tx.description).includes('MB WAY') || normalizeText(tx.description).includes('MBWAY')) {
    const mbway = ctx.mbwayTag;
    if (mbway && !tagIds.has(mbway.id)) { tagIds.add(mbway.id); confidence = Math.max(confidence, 0.9); reasons.push('MBWAY'); }
  }

  if (tx.is_locked) categoryId = tx.category_id || null;
  const changed = categoryId !== tx.category_id || personId !== tx.person_id ||
    [...tagIds].some((id) => !(ctx.tagsByTx.get(tx.id) || []).includes(id));
  if (!changed) return null;
  return {
    transaction_id: tx.id, date: tx.date, amount: tx.amount, description: tx.description,
    keyword: key, category_id: categoryId, category_name: ctx.categories.get(categoryId)?.name || null,
    person_id: personId, person_name: ctx.peopleById.get(personId)?.name || null,
    tag_ids: [...tagIds], tag_names: [...tagIds].map((id) => ctx.tagsById.get(id)?.name).filter(Boolean),
    confidence, reasons: [...new Set(reasons)],
    history_count: historyBest?.count || 0,
    history_share: hist?.total ? Math.round((historyBest?.count || 0) / hist.total * 100) / 100 : 0,
    ambiguous: historyAmbiguous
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

// Pagamentos repetidos do mesmo comerciante/valor (ex.: viagens Tmp €1,40)
// são rotina, não duplicados: datas diferentes só contam com hash igual, e
// no mesmo dia exige-se descrição normalizada exata. Alta confiança (>=0,95,
// elegível para lote) só mesmo dia + descrição exata fora de rotina, ou hash.
const ROUTINE_MIN_OCCURRENCES = 4;

function duplicateConfidence({ days, exact, sameHash, routine }) {
  if (sameHash) return 0.99;
  if (days === 0 && exact) return routine ? 0.85 : 0.98;
  if (days === 0) return 0.9;
  return exact ? 0.85 : 0.8;
}

function isFalseDuplicatePair({ days, exact, sameHash, routine }) {
  if (!routine || sameHash) return false;
  return days > 0 || !exact;
}

function findDuplicates(transactions, dismissed = new Set()) {
  const groups = new Map();
  for (const tx of transactions) {
    const merchant = merchantKey(tx.description);
    if (!merchant) continue;
    const key = `${tx.account_id}:${tx.amount}:${merchant}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tx);
  }
  const candidates = [];
  for (const group of groups.values()) {
    const routine = group.length >= ROUTINE_MIN_OCCURRENCES;
    const sorted = [...group].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        const days = Math.abs((Date.parse(sorted[j].date) - Date.parse(sorted[i].date)) / 86400000);
        if (days > 3) break;
        if (dismissed.has(pairKey(sorted[i].id, sorted[j].id))) continue;
        const exact = normalizeText(sorted[i].description) === normalizeText(sorted[j].description);
        const sameHash = Boolean(sorted[i].external_hash) && sorted[i].external_hash === sorted[j].external_hash;
        if (isFalseDuplicatePair({ days, exact, sameHash, routine })) continue;
        candidates.push({
          transaction_ids: [sorted[i].id, sorted[j].id], amount: sorted[i].amount,
          dates: [sorted[i].date, sorted[j].date], description: sorted[i].description,
          days_apart: days, exact_description: exact,
          transactions: [duplicateView(sorted[i]), duplicateView(sorted[j])],
          confidence: duplicateConfidence({ days, exact, sameHash, routine })
        });
      }
    }
  }
  // Pares únicos: cada movimento aparece no máximo num par (sem combinatória).
  candidates.sort((a, b) => b.confidence - a.confidence || a.days_apart - b.days_apart);
  const used = new Set();
  const duplicates = [];
  for (const candidate of candidates) {
    if (candidate.transaction_ids.some((id) => used.has(id))) continue;
    candidate.transaction_ids.forEach((id) => used.add(id));
    duplicates.push(candidate);
    if (duplicates.length >= 50) break;
  }
  return duplicates;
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

// Índice por token/acrónimo/prefixo + cache por comerciante: sem O(tx × pessoas).
function buildPeopleNameIndex(peopleWithKeywords) {
  const index = new Map();
  const add = (key, person) => {
    if (!key) return;
    if (!index.has(key)) index.set(key, new Set());
    index.get(key).add(person);
  };
  for (const person of peopleWithKeywords) {
    for (const label of [person.name, ...(person.keywords || [])]) {
      const tokens = nameTokens(label);
      for (const token of tokens) { add(token, person); add(token.slice(0, 3), person); }
      if (tokens.length >= 2) add(tokens.map((w) => w[0]).join(''), person);
    }
  }
  return index;
}

function fuzzyPersonMatch(ctx, key) {
  if (ctx.fuzzyCache.has(key)) return ctx.fuzzyCache.get(key);
  const candidates = new Set();
  for (const token of nameTokens(key)) {
    for (const lookup of [token, token.slice(0, 3)]) {
      for (const person of ctx.peopleNameIndex.get(lookup) || []) candidates.add(person);
    }
  }
  const scored = [...candidates].map((person) => ({
    person,
    score: Math.max(nameSimilarity(key, person.name).score,
      ...(person.keywords || []).map((keyword) => nameSimilarity(key, keyword).score))
  })).filter((entry) => entry.score >= 0.78).sort((a, b) => b.score - a.score);
  let result = null;
  if (scored.length) {
    const [best, second] = scored;
    const ambiguous = second && best.score - second.score < 0.03;
    result = {
      person: best.person, score: best.score,
      confidence: ambiguous ? 0.7 : best.score >= 0.92 ? Math.min(0.9, best.score) : Math.min(0.79, best.score)
    };
  }
  ctx.fuzzyCache.set(key, result);
  return result;
}

function computeAllSuggestions() {
  const db = getDatabase();
  const transactions = loadTransactions(db);
  const tagsByTx = loadTagsByTransaction(db);
  const categories = new Map(db.prepare('SELECT * FROM categories').all().map((c) => [c.id, c]));
  const people = db.prepare('SELECT * FROM people').all();
  const tags = db.prepare('SELECT * FROM tags').all();
  const ctx = {
    tagsByTx, categories, categoryList: [...categories.values()], people, tags,
    matchRule: ruleService.createRuleMatcher(),
    categoriesByNormalizedName: new Map([...categories.values()].map((c) => [normalizeText(c.name), c])),
    peopleWithKeywords: people.map((p) => ({
      ...p,
      keywords: (p.match_keywords || p.name).split(',').map(normalizeText).filter((k) => k.length >= 3)
    })),
    mbwayTag: tags.find((t) => normalizeText(t.name) === 'MBWAY') || null,
    peopleById: new Map(people.map((p) => [p.id, p])),
    tagsById: new Map(tags.map((t) => [t.id, t])),
    history: buildHistory(transactions, tagsByTx),
    fuzzyCache: new Map()
  };
  ctx.peopleNameIndex = buildPeopleNameIndex(ctx.peopleWithKeywords);
  const allSuggestions = transactions
    .map((tx) => suggestForTransaction(tx, ctx)).filter(Boolean)
    .sort((a, b) => b.confidence - a.confidence);
  return { db, transactions, allSuggestions };
}

export function computeAllSuggestionsForAutomation() { return computeAllSuggestions(); }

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

// Travar explosão de regras aprendidas (970 -> 1025 num diagnóstico):
// só aprende comerciantes repetidos, nunca keywords genéricas, uma vez por
// keyword/lote e com teto de regras novas por lote.
const GENERIC_LEARN_KEYWORDS = new Set([
  'TRANSFERENCIA', 'LEVANTAMENTO', 'PAGAMENTO', 'COMPRA', 'TRF', 'PAG',
  'MBWAY', 'MB WAY', 'DEPOSITO', 'CREDITO', 'DEBITO', 'ANULACAO', 'REEMBOLSO'
]);
const LEARN_MIN_OCCURRENCES = 3;
const LEARN_MAX_NEW_PER_BATCH = 25;

function createLearnContext(db) {
  const merchantCounts = new Map();
  for (const row of db.prepare('SELECT description FROM transactions').all()) {
    const key = merchantKey(row.description);
    if (key) merchantCounts.set(key, (merchantCounts.get(key) || 0) + 1);
  }
  const existingByKeyword = new Map();
  for (const rule of db.prepare('SELECT * FROM categorization_rules').all()) {
    const key = normalizeText(rule.keyword);
    if (!existingByKeyword.has(key)) existingByKeyword.set(key, []);
    existingByKeyword.get(key).push(rule);
  }
  return { merchantCounts, existingByKeyword, seen: new Map(), newRules: 0, skipped: 0 };
}

function learnRule(db, item, learned, ctx) {
  const keyword = normalizeText(item.keyword);
  const outcome = `${item.category_id || ''}|${item.person_id || ''}|${[...(item.tag_ids || [])].sort((a, b) => a - b).join(',')}`;
  if (keyword.length < 3 || GENERIC_LEARN_KEYWORDS.has(keyword)
    || (!item.category_id && !item.person_id && !(item.tag_ids || []).length)
    || ctx.seen.has(keyword)
    || (ctx.merchantCounts.get(keyword) || 0) < LEARN_MIN_OCCURRENCES) {
    ctx.skipped += 1;
    return;
  }
  ctx.seen.set(keyword, outcome);
  const sameKeyword = ctx.existingByKeyword.get(keyword) || [];
  const existing = sameKeyword.find((r) => r.match_type === 'CONTAINS' && !r.account_id);
  if (!existing && sameKeyword.length) { ctx.skipped += 1; return; } // variante com outro âmbito: não duplicar
  if (!existing && ctx.newRules >= LEARN_MAX_NEW_PER_BATCH) { ctx.skipped += 1; return; }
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
    ctx.newRules += 1;
    learned.push({ rule_id: ruleId, previous: null });
  }
}

// Alias aprendido só após confirmação do utilizador (aplicar sugestão de
// nome parecido): keyword do movimento passa a match_keyword do perfil,
// sem criar regras. Teto e dedupe evitam explosão.
function learnPersonAlias(db, item, aliases) {
  const keyword = normalizeText(item.keyword);
  if (!item.person_id || keyword.length < 3 || GENERIC_LEARN_KEYWORDS.has(keyword)) return;
  if (!(item.reasons || []).some((r) => r === 'NAME_SIMILAR' || r === 'NAME_PARTIAL')) return;
  if (aliases.some((a) => a.person_id === Number(item.person_id))) return;
  const person = db.prepare('SELECT * FROM people WHERE id = ?').get(Number(item.person_id));
  if (!person) return;
  const current = String(person.match_keywords || '').split(',').map((k) => k.trim()).filter(Boolean);
  if (current.length >= 20 || current.some((k) => normalizeText(k) === keyword)
    || normalizeText(person.name) === keyword) return;
  aliases.push({ person_id: person.id, previous_keywords: person.match_keywords });
  db.prepare('UPDATE people SET match_keywords = ? WHERE id = ?')
    .run([...current, keyword].join(', '), person.id);
}

// --- Triagem: 4 filas limpas (contadores honestos) ---
// Fila 1 Por categorizar (grupos sem categoria), 2 Transferências por
// ligar (pares prováveis + TRF sem par), 3 Quarentena & duplicados,
// 4 Enriquecimento pessoa/tag (opcional, colapsado por defeito na UI).
// O contador principal conta só ação real: movimentos distintos das
// filas 1-3 mais itens de quarentena. Enriquecimento (incl. só-tag)
// nunca inflaciona o contador principal.
const TRIAGE_LIST_CAP = 200;

function enrichmentOf(transactions, allSuggestions, tagsByTx) {
  const txById = new Map(transactions.map((tx) => [tx.id, tx]));
  const items = [];
  for (const s of allSuggestions) {
    const tx = txById.get(s.transaction_id);
    if (!tx || s.category_id !== tx.category_id) continue; // categoria = fila 1
    const personChange = s.person_id !== tx.person_id;
    const currentTags = tagsByTx.get(tx.id) || [];
    const tagChange = s.tag_ids.some((id) => !currentTags.includes(id));
    if (personChange || tagChange) {
      items.push({ ...s, enrichment_kind: personChange ? 'person' : 'tag_only' });
    }
  }
  return items;
}

export function getTriageQueues() {
  const { db, transactions, allSuggestions } = computeAllSuggestions();
  const tagsByTx = loadTagsByTransaction(db);
  const uncat = transactionService.getUncategorizedGroups();
  const preview = transactionService.previewInternalTransferPairs();
  const pairIds = new Set(preview.pairs.flatMap((p) => [p.out_transaction.id, p.in_transaction.id]));
  const unpairedTrf = transactions.filter(
    (tx) => !pairIds.has(tx.id) && !tx.linked_transaction_id && isUncategorizedTransferLike(tx));
  const duplicates = findDuplicates(transactions, dismissedDuplicatePairs(db));
  const quarantinePending = quarantineRepo.countPending();
  const quarantineImpact = db.prepare(
    "SELECT COALESCE(SUM(ABS(amount)), 0) AS impact FROM import_quarantine WHERE status = 'PENDING'"
  ).get().impact;
  const enrichment = enrichmentOf(transactions, allSuggestions, tagsByTx);

  const actionIds = new Set();
  for (const group of uncat.groups) group.transactionIds.forEach((id) => actionIds.add(id));
  pairIds.forEach((id) => actionIds.add(id));
  unpairedTrf.forEach((tx) => actionIds.add(tx.id));
  duplicates.forEach((d) => d.transaction_ids.forEach((id) => actionIds.add(id)));

  return {
    // Definição: movimentos distintos por tratar nas filas 1-3 +
    // itens em quarentena. Enriquecimento fora, sempre.
    main_action_count: actionIds.size + quarantinePending,
    queues: {
      uncategorized: {
        count: uncat.totalUncategorized,
        group_count: uncat.groups.length,
        impact_cents: uncat.groups.reduce((sum, g) => sum + g.impactAmount, 0),
        total_cents: uncat.groups.reduce((sum, g) => sum + g.totalAmount, 0),
        groups: uncat.groups.slice(0, TRIAGE_LIST_CAP).map((g) => ({
          entity_key: g.entityKey, sample_description: g.sampleDescription,
          count: g.count, total_cents: g.totalAmount, impact_cents: g.impactAmount,
          first_date: g.firstDate, last_date: g.lastDate
        })),
        groups_truncated: uncat.groups.length > TRIAGE_LIST_CAP
      },
      transfers: {
        count: preview.pairs.length + unpairedTrf.length,
        pair_count: preview.pairs.length,
        unpaired_trf_count: unpairedTrf.length,
        skipped_ambiguous: preview.skipped_ambiguous,
        impact_cents: preview.pairs.reduce((sum, p) => sum + p.amount, 0)
          + unpairedTrf.reduce((sum, tx) => sum + Math.abs(tx.amount), 0),
        pairs: preview.pairs.slice(0, TRIAGE_LIST_CAP).map((p) => ({
          out_transaction: p.out_transaction, in_transaction: p.in_transaction,
          amount: p.amount, days_diff: p.days_diff, confidence: p.confidence
        })),
        pairs_truncated: preview.pairs.length > TRIAGE_LIST_CAP,
        unpaired_trf: unpairedTrf.slice(0, TRIAGE_LIST_CAP).map((tx) => ({
          id: tx.id, date: tx.date, amount: tx.amount, description: tx.description,
          account_name: tx.account_name || null
        })),
        unpaired_trf_truncated: unpairedTrf.length > TRIAGE_LIST_CAP
      },
      quarantine_duplicates: {
        count: quarantinePending + duplicates.length,
        quarantine_pending: quarantinePending,
        duplicate_pairs: duplicates.length,
        impact_cents: quarantineImpact
          + duplicates.reduce((sum, d) => sum + Math.abs(d.amount), 0),
        duplicates
      },
      enrichment: {
        count: enrichment.length,
        person_count: enrichment.filter((s) => s.enrichment_kind === 'person').length,
        tag_only_count: enrichment.filter((s) => s.enrichment_kind === 'tag_only').length,
        impact_cents: enrichment.reduce((sum, s) => sum + Math.abs(s.amount), 0),
        collapsed_by_default: true,
        included_in_main_count: false,
        suggestions: enrichment.slice(0, TRIAGE_LIST_CAP),
        suggestions_truncated: enrichment.length > TRIAGE_LIST_CAP
      }
    }
  };
}

function findUncategorizedGroup(entityKey) {
  const key = normalizeText(entityKey);
  if (!key) throw createHttpError(400, 'Grupo inválido.');
  const group = transactionService.getUncategorizedGroups().groups
    .find((g) => g.entityKey === key);
  if (!group) throw createHttpError(404, 'Este grupo já não existe. Atualiza a lista.');
  return group;
}

// Pré-visualização antes de classificar: quantos movimentos afeta já e,
// se a regra (opt-in) for criada, quantos outros sem categoria ela
// apanharia hoje. Nada é alterado aqui.
export function previewClassifyGroup(payload = {}) {
  const db = getDatabase();
  const group = findUncategorizedGroup(payload.entity_key);
  const createRule = payload.create_rule === true;
  const groupIds = new Set(group.transactionIds);
  let incompatible = 0;
  if (payload.category_id) {
    const category = db.prepare('SELECT * FROM categories WHERE id = ?')
      .get(Number(payload.category_id));
    if (!category) throw createHttpError(400, 'A categoria indicada não existe.');
    const rows = db.prepare(
      'SELECT id, amount, type FROM transactions WHERE category_id IS NULL'
    ).all().filter((tx) => groupIds.has(tx.id));
    incompatible = rows.filter((tx) => !categoryFitsAmount(category, tx)).length;
  }
  let rulePreview = null;
  if (createRule) {
    const keyword = group.entityKey;
    const existing = db.prepare(
      "SELECT id FROM categorization_rules WHERE match_type = 'CONTAINS' AND account_id IS NULL AND UPPER(keyword) = ?"
    ).get(keyword);
    const outside = db.prepare(
      `SELECT description FROM transactions
       WHERE category_id IS NULL AND is_locked = 0
         AND type NOT IN ('TRANSFER', 'REFUND', 'DEBT_SETTLEMENT')`
    ).all().filter((row) => normalizeText(row.description).includes(keyword)).length;
    rulePreview = {
      keyword,
      existing_rule: Boolean(existing),
      // Sem categoria fora do grupo que a regra apanharia hoje
      // (o grupo em si já entra na classificação).
      matching_uncategorized_outside_group: Math.max(0, outside - group.count)
    };
  }
  return {
    entity_key: group.entityKey,
    affects_count: group.count,
    total_cents: group.totalAmount,
    impact_cents: group.impactAmount,
    incompatible_count: incompatible,
    create_rule: createRule,
    rule_preview: rulePreview
  };
}

// Classificar um grupo inteiro num clique (200+ incluído): o servidor
// recalcula os ids do grupo, aplica categoria + regra opcional numa só
// transação e regista snapshot para o Desfazer atómico existente
// (ORGANIZATION_BATCH). Regra só com create_rule: true (opt-in).
export function classifyUncategorizedGroup(payload = {}) {
  const categoryId = Number(payload.category_id);
  if (!categoryId) throw createHttpError(400, 'Escolhe uma categoria.');
  const createRule = payload.create_rule === true;
  const db = getDatabase();
  return db.transaction(() => {
    const group = findUncategorizedGroup(payload.entity_key);
    if (payload.expected_count !== undefined
      && Number(payload.expected_count) !== group.count) {
      throw createHttpError(409, 'O grupo mudou entretanto. Atualiza a lista e confirma outra vez.');
    }
    const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(categoryId);
    if (!category) throw createHttpError(400, 'A categoria indicada não existe.');
    const snapshot = [];
    const update = db.prepare(`UPDATE transactions SET category_id = ?,
        is_locked = 1, classification_source = 'manual', review_status = 'ok',
        updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ?`);
    // Pré-carga em massa: grupo de milhares sem N+1 queries.
    const groupIds = new Set(group.transactionIds);
    const txById = new Map(db.prepare(
      'SELECT * FROM transactions WHERE category_id IS NULL'
    ).all().filter((tx) => groupIds.has(tx.id)).map((tx) => [tx.id, tx]));
    const tagsByTx = new Map();
    for (const row of db.prepare('SELECT transaction_id, tag_id FROM transaction_tags').all()) {
      if (!groupIds.has(row.transaction_id)) continue;
      if (!tagsByTx.has(row.transaction_id)) tagsByTx.set(row.transaction_id, []);
      tagsByTx.get(row.transaction_id).push(row.tag_id);
    }
    for (const id of group.transactionIds) {
      const tx = txById.get(id);
      if (!tx || tx.category_id !== null) {
        throw createHttpError(409, 'O grupo mudou entretanto. Atualiza a lista e confirma outra vez.');
      }
      if (!categoryFitsAmount(category, tx)) {
        throw createHttpError(400, 'A categoria não combina com o sinal de todos os movimentos do grupo. Escolhe uma categoria de ambos os sinais ou divide o grupo.');
      }
      snapshot.push({
        transaction_id: tx.id, category_id: tx.category_id, person_id: tx.person_id,
        is_locked: tx.is_locked ?? 0,
        classification_source: tx.classification_source ?? 'unclassified',
        review_status: tx.review_status ?? 'needs_review',
        tag_ids: tagsByTx.get(tx.id) || []
      });
      update.run(categoryId, tx.id);
    }
    const learned = [];
    let ruleCreated = false;
    if (createRule) {
      const keyword = group.entityKey;
      if (keyword.length < 3 || GENERIC_LEARN_KEYWORDS.has(keyword)) {
        throw createHttpError(400, 'Este grupo é genérico demais para virar regra.');
      }
      const existing = db.prepare(
        "SELECT * FROM categorization_rules WHERE match_type = 'CONTAINS' AND account_id IS NULL AND UPPER(keyword) = ?"
      ).get(keyword);
      if (existing) {
        learned.push({
          rule_id: existing.id,
          previous: {
            ...existing,
            tag_ids: db.prepare('SELECT tag_id FROM categorization_rule_tags WHERE rule_id = ?')
              .all(existing.id).map((r) => r.tag_id)
          }
        });
        db.prepare('UPDATE categorization_rules SET category_id = ?, is_active = 1 WHERE id = ?')
          .run(categoryId, existing.id);
      } else {
        const result = db.prepare(`INSERT INTO categorization_rules
          (keyword, match_type, category_id, priority, is_active) VALUES (?, 'CONTAINS', ?, 5, 1)`)
          .run(keyword, categoryId);
        learned.push({ rule_id: Number(result.lastInsertRowid), previous: null });
        ruleCreated = true;
      }
    }
    const audit = db.prepare(
      "INSERT INTO audit_log (action, entity, details, after_json) VALUES ('ORGANIZATION_BATCH', 'transaction', ?, ?)"
    ).run(
      JSON.stringify({
        snapshot, learned, aliases: [],
        triage: { entity_key: group.entityKey, create_rule: createRule }
      }),
      JSON.stringify(captureAfterState(db, snapshot.map((x) => x.transaction_id))));
    return {
      applied: snapshot.length,
      entity_key: group.entityKey,
      category_id: categoryId,
      total_cents: group.totalAmount,
      impact_cents: group.impactAmount,
      rule_created: ruleCreated,
      rule_updated: createRule && !ruleCreated,
      batch_id: Number(audit.lastInsertRowid)
    };
  })();
}

export function applyOrganizationSuggestions(payload = {}, internal = {}) {
  const maxItems = internal.auto ? 10000 : 500;
  if (Array.isArray(payload.items) && payload.items.length > maxItems) {
    throw createHttpError(400, `Máximo de ${maxItems} itens por lote.`);
  }
  let items = Array.isArray(payload.items) ? payload.items : [];
  if (payload.apply_all) {
    const excluded = new Set((payload.excluded_ids || []).map(Number));
    const parsedMin = Number(payload.min_confidence);
    const minConfidence = payload.min_confidence === undefined || !Number.isFinite(parsedMin)
      ? 0.8 : Math.min(Math.max(parsedMin, 0), 1);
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
    const aliases = [];
    const learnCtx = payload.learn ? createLearnContext(db) : null;
    for (const item of items) {
      const tx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(Number(item.transaction_id));
      if (!tx) throw createHttpError(404, 'Movimento não encontrado.');
      assertExists(db, 'categories', item.category_id, 'A categoria indicada não existe.');
      if (item.category_id) {
        const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(item.category_id));
        if (!categoryFitsAmount(category, tx)) {
          throw createHttpError(400, 'A categoria não combina com o sinal do movimento (positivo é entrada/reembolso). Atualiza a lista.');
        }
      }
      assertExists(db, 'people', item.person_id, 'O perfil (Pessoa/Entidade) indicado não existe.');
      const tagIds = [...new Set((item.tag_ids || []).map(Number).filter(Boolean))];
      tagIds.forEach((id) => assertExists(db, 'tags', id, 'A tag indicada não existe.'));
      snapshot.push({
        transaction_id: tx.id, category_id: tx.category_id, person_id: tx.person_id,
        is_locked: tx.is_locked ?? 0,
        classification_source: tx.classification_source ?? 'unclassified',
        review_status: tx.review_status ?? 'needs_review',
        tag_ids: db.prepare('SELECT tag_id FROM transaction_tags WHERE transaction_id = ?').all(tx.id).map((r) => r.tag_id)
      });
      // Sugestão confirmada pelo utilizador bloqueia a classificação;
      // movimento já bloqueado nunca muda de categoria por sugestão.
      db.prepare(`UPDATE transactions SET
          category_id = CASE WHEN is_locked = 1 THEN category_id
            ELSE COALESCE(?, category_id) END,
          person_id = COALESCE(?, person_id),
          is_locked = CASE WHEN ? IS NOT NULL AND is_locked = 0 AND ? = 0 THEN 1 ELSE is_locked END,
          classification_source = CASE WHEN ? IS NOT NULL AND is_locked = 0
            THEN ? ELSE classification_source END,
          review_status = CASE WHEN ? IS NOT NULL AND is_locked = 0
            THEN 'ok' ELSE review_status END,
          updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now')
        WHERE id = ?`)
        .run(item.category_id || null, item.person_id || null,
          item.category_id || null, internal.auto ? 1 : 0,
          item.category_id || null, internal.auto ? 'auto' : 'suggestion',
          item.category_id || null, tx.id);
      for (const tagId of tagIds) {
        db.prepare('INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)').run(tx.id, tagId);
      }
      learnPersonAlias(db, item, aliases);
      if (payload.learn) learnRule(db, { ...item, tag_ids: tagIds }, learned, learnCtx);
    }
    const audit = db.prepare("INSERT INTO audit_log (action, entity, details, after_json) VALUES ('ORGANIZATION_BATCH', 'transaction', ?, ?)")
      .run(JSON.stringify({ snapshot, learned, aliases, automation: internal.auto ? { safe: true, threshold: 0.95 } : undefined }),
        JSON.stringify(captureAfterState(db, snapshot.map((x) => x.transaction_id))));
    return { applied: items.length, batch_id: Number(audit.lastInsertRowid), learned_rules: learned.length, learned_aliases: aliases.length, learned_skipped: learnCtx?.skipped || 0 };
  })();
}

// --- Automatização segura: só exceções ficam para o utilizador ---
const SAFE_AUTOMATION_THRESHOLD = 0.95;
const SAFE_AUTOMATION_LARGE_CENTS = 100000; // >= 1000 EUR fica manual
const SAFE_AUTOMATION_MAX_BATCH = 10000;

export function runSafeAutomation(payload = {}) {
  const { db, transactions, allSuggestions } = computeAllSuggestions();
  const suggestionById = new Map(allSuggestions.map((s) => [s.transaction_id, s]));
  const uncategorized = transactions.filter((tx) => !tx.category_id
    && !['TRANSFER', 'REFUND', 'DEBT_SETTLEMENT'].includes(tx.type));
  const eligible = [];
  const exceptions = { below_threshold: 0, ambiguous: 0, large_amount: 0, locked: 0, deferred: 0 };
  for (const tx of uncategorized) {
    const s = suggestionById.get(tx.id);
    const safe = !tx.is_locked && Math.abs(tx.amount) < SAFE_AUTOMATION_LARGE_CENTS
      && s?.category_id && s.confidence >= SAFE_AUTOMATION_THRESHOLD && !s.ambiguous
      && s.reasons.some((r) => ['RULE', 'HISTORY', 'KNOWN_ENTITY'].includes(r));
    if (safe && eligible.length < SAFE_AUTOMATION_MAX_BATCH) {
      // Só categoria: pessoa/tag de menor evidência não entra no lote.
      eligible.push({
        transaction_id: tx.id, category_id: s.category_id, person_id: null,
        tag_ids: [], keyword: s.keyword, reasons: s.reasons
      });
    } else if (tx.is_locked) exceptions.locked += 1;
    else if (Math.abs(tx.amount) >= SAFE_AUTOMATION_LARGE_CENTS) exceptions.large_amount += 1;
    else if (safe) exceptions.deferred += 1;
    else if (s?.ambiguous) exceptions.ambiguous += 1;
    else exceptions.below_threshold += 1;
  }
  const applied = eligible.length
    ? applyOrganizationSuggestions(
      { items: eligible, learn: payload.learn === true }, { auto: true })
    : { applied: 0, batch_id: null, learned_rules: 0, learned_aliases: 0, learned_skipped: 0 };
  const remaining = db.prepare(`SELECT COUNT(*) AS n FROM transactions
    WHERE category_id IS NULL AND type NOT IN ('TRANSFER', 'REFUND', 'DEBT_SETTLEMENT')`).get().n;
  return {
    ...applied,
    threshold: SAFE_AUTOMATION_THRESHOLD,
    large_amount_cents: SAFE_AUTOMATION_LARGE_CENTS,
    eligible: eligible.length,
    remaining_uncategorized: remaining,
    exceptions
  };
}

export function undoOrganizationBatch(batchId, { force = false } = {}) {
  const db = getDatabase();
  const entry = db.prepare('SELECT * FROM audit_log WHERE id = ?').get(Number(batchId));
  if (!entry || entry.action !== 'ORGANIZATION_BATCH' || entry.undone_at) {
    throw createHttpError(400, 'Esta ação não pode ser desfeita.');
  }
  assertUndoNoConflict(db, entry, { force });
  const { snapshot = [], learned = [], aliases = [] } = JSON.parse(entry.details || '{}');
  return db.transaction(() => {
    for (const item of snapshot) {
      db.prepare(`UPDATE transactions SET category_id = ?, person_id = ?,
          is_locked = ?, classification_source = ?, review_status = ?,
          updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ?`)
        .run(item.category_id, item.person_id, item.is_locked ?? 0,
          item.classification_source ?? 'unclassified',
          item.review_status ?? 'needs_review', item.transaction_id);
      db.prepare('DELETE FROM transaction_tags WHERE transaction_id = ?').run(item.transaction_id);
      for (const tagId of item.tag_ids || []) {
        db.prepare('INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)').run(item.transaction_id, tagId);
      }
    }
    for (const alias of aliases) {
      db.prepare('UPDATE people SET match_keywords = ? WHERE id = ?').run(alias.previous_keywords ?? null, alias.person_id);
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
