// Imports
import { getDatabase } from '../db/database.js';
import { createHttpError } from '../utils/validation.js';
import { normalizeText, merchantKey, descriptionKind } from '../utils/merchant.js';
import { restoreTransactionRefs, snapshotTransactionRefs } from '../utils/transactionRefs.js';
import { assertUndoNoConflict, captureAfterState } from './auditSnapshot.js';
import * as transactionService from './transactionService.js';
import { ensureReviewTables, pairKey, findDuplicates, findRecurringCandidates, isFalseDuplicatePair, ROUTINE_MIN_OCCURRENCES } from './organization/detection.js';
import { createTriage } from './organization/triage.js';
import { computeAllSuggestions, loadTransactions, loadTagsByTransaction, categoryFitsAmount } from './organization/suggestions.js';

export { normalizeText, merchantKey, descriptionKind };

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

// --- Triagem / automatização segura (organization/triage.js) ---
const triage = createTriage({ computeAllSuggestions, loadTagsByTransaction, dismissedDuplicatePairs, applyOrganizationSuggestions });
export const getTriageQueues = triage.getTriageQueues;
export const runSafeAutomation = triage.runSafeAutomation;
