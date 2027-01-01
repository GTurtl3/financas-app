// Imports
import { getDatabase } from '../db/database.js';
import { createHttpError } from '../utils/validation.js';
import { normalizeText, merchantKey, descriptionKind } from '../utils/merchant.js';
import { assertUndoNoConflict, captureAfterState } from './auditSnapshot.js';
import * as transactionService from './transactionService.js';
import { findDuplicates, findRecurringCandidates } from './organization/detection.js';
import { createTriage } from './organization/triage.js';
import { computeAllSuggestions, loadTagsByTransaction, categoryFitsAmount } from './organization/suggestions.js';
import { dismissedDuplicatePairs } from './organization/review.js';
export { dismissDuplicate, resolveDuplicates, undoDuplicateAction, dismissRecurring, createRecurringFromCandidate } from './organization/review.js';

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
    // Aprendizagem nunca sobrescreve categoria diferente de regra existente:
    // um lote errado não pode converter regras (ex.: salário) noutra categoria.
    if (existing.category_id && item.category_id
      && Number(existing.category_id) !== Number(item.category_id)) {
      ctx.skipped += 1;
      return;
    }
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
    .find((g) => normalizeText(g.entityKey) === key);
  if (!group) throw createHttpError(404, 'Este grupo já não existe. Atualiza a lista.');
  return group;
}

// Pré-visualização antes de classificar: quantos movimentos afeta já e,
// se a regra (opt-in) for criada, quantos outros sem categoria ela
// apanharia hoje. Nada é alterado aqui.
export function previewClassifyGroup(payload = {}) {
  const db = getDatabase();
  const group = findUncategorizedGroup(payload.entity_key);
  // Canal nunca vira regra (categorizaria o canal inteiro no futuro).
  const createRule = payload.create_rule === true && !group.isChannel;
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
    const keyword = group.entityKey.replace(/^OPACO /, '');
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
  const db = getDatabase();
  return db.transaction(() => {
    const group = findUncategorizedGroup(payload.entity_key);
    if (!group.decidable) {
      throw createHttpError(400, 'Este grupo é canal/opaco sem entidade: não se categoriza inteiro. Revê os movimentos ou decide um cluster de montante repetido.');
    }
    const createRule = payload.create_rule === true && !group.isChannel;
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
      const keyword = group.entityKey.replace(/^OPACO /, '');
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
    const requestedMin = payload.min_confidence === undefined || !Number.isFinite(parsedMin)
      ? 0.8 : Math.min(Math.max(parsedMin, 0), 1);
    // Piso do servidor: baixar de 80% em apply_all exige confirmação
    // manual explícita + total esperado (seleção revista na UI, com
    // step-up e undo). Sem isso, min_confidence do cliente é ignorado
    // abaixo do piso — nunca aplica baixa confiança em massa às cegas.
    const manualConfirmed = payload.manual_confirmation === true
      && Number.isFinite(Number(payload.expected_total));
    const minConfidence = manualConfirmed ? requestedMin : Math.max(requestedMin, 0.8);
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
    let skippedLocked = 0;
    const learnCtx = payload.learn ? createLearnContext(db) : null;
    for (const item of items) {
      const tx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(Number(item.transaction_id));
      if (!tx) throw createHttpError(404, 'Movimento não encontrado.');
      // Bloqueado é intocável por automação/sugestão: categoria, pessoa e tags.
      if (tx.is_locked) { skippedLocked += 1; continue; }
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
    return { applied: snapshot.length, skipped_locked: skippedLocked, batch_id: Number(audit.lastInsertRowid), learned_rules: learned.length, learned_aliases: aliases.length, learned_skipped: learnCtx?.skipped || 0 };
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

// --- Triagem / automatização segura (organization/triage.js) ---
const triage = createTriage({ computeAllSuggestions, loadTagsByTransaction, dismissedDuplicatePairs, applyOrganizationSuggestions });
export const getTriageQueues = triage.getTriageQueues;
export const runSafeAutomation = triage.runSafeAutomation;
