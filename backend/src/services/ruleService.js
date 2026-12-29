// Imports
import { getDatabase } from '../db/database.js';
import * as ruleRepo from '../repositories/ruleRepository.js';
import * as categoryRepo from '../repositories/categoryRepository.js';
import * as accountRepo from '../repositories/accountRepository.js';
import * as personRepo from '../repositories/personRepository.js';
import * as transactionRepo from '../repositories/transactionRepository.js';
import * as tagRepo from '../repositories/tagRepository.js';
import * as tagService from './tagService.js';
import { captureAfterState } from './auditSnapshot.js';
import { isGenericKeyword } from '../utils/merchant.js';
import {
  createHttpError,
  optionalId,
  requireEnum,
  requireIntegerInRange,
  requireNonEmptyString,
  requirePlainObject
} from '../utils/validation.js';

// Variables
const MATCH_TYPES = ['CONTAINS', 'EXACT', 'STARTS_WITH'];
const AUTO_TYPES = ['EXPENSE', 'INCOME', 'TRANSFER', 'REFUND', 'DEBT_SETTLEMENT'];

// Helper Methods
function assertRelationsExist(categoryId, personId, accountId) {
  if (categoryId !== null && categoryId !== undefined && !categoryRepo.findById(categoryId)) {
    throw createHttpError(400, 'A categoria indicada não existe.');
  }
  if (personId !== null && personId !== undefined && !personRepo.findById(personId)) {
    throw createHttpError(400, 'O perfil (Pessoa/Entidade) indicado não existe.');
  }
  if (accountId !== null && accountId !== undefined && !accountRepo.findById(accountId)) {
    throw createHttpError(400, 'A conta indicada não existe.');
  }
}

// Normalização para matching: minúsculas sem acentos e espaços colapsados,
// para "alimentação" apanhar "ALIMENTACAO" do extrato (e vice-versa).
export function normalizeRuleText(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function doesTextMatchRule(text, rule) {
  const keyword = rule.keyword_normalized ?? normalizeRuleText(rule.keyword);
  if (!keyword) return false;
  if (rule.match_type === 'EXACT') return text === keyword;
  if (rule.match_type === 'STARTS_WITH') return text.startsWith(keyword);
  return text.includes(keyword);
}

// Matcher reutilizável: regras lidas uma vez, não uma query por movimento.
export function createRuleMatcher(activeRules = ruleRepo.findActive()) {
  const rules = activeRules.map((rule) => ({
    ...rule,
    keyword_normalized: normalizeRuleText(rule.keyword)
  }));
  // Saída antecipada exata (60k movimentos × centenas de regras): quando
  // todos os campos que alguma regra pode preencher já estão preenchidos
  // (e todas as tags possíveis recolhidas), as regras restantes não
  // podem alterar o resultado. O conjunto "alcançável" ignora o filtro
  // de conta — é um superconjunto, só atrasa a saída, nunca a antecipa.
  const reachable = {
    category: rules.some((rule) => rule.category_id),
    person: rules.some((rule) => rule.person_id),
    autoType: rules.some((rule) => rule.auto_type),
    tagIds: new Set(rules.flatMap((rule) => (rule.tags || []).map((tag) => tag.id)))
  };
  return (description, accountId) => {
    const text = normalizeRuleText(description);
    let categoryId = null;
    let personId = null;
    let autoType = null;
    const tagIdSet = new Set();
    for (const rule of rules) {
      const appliesToAccount = rule.account_id === null || rule.account_id === accountId;
      if (!appliesToAccount || !doesTextMatchRule(text, rule)) continue;
      if (categoryId === null && rule.category_id) categoryId = rule.category_id;
      if (personId === null && rule.person_id) personId = rule.person_id;
      if (autoType === null && rule.auto_type) autoType = rule.auto_type;
      for (const tag of rule.tags || []) tagIdSet.add(tag.id);
      if ((categoryId !== null || !reachable.category)
        && (personId !== null || !reachable.person)
        && (autoType !== null || !reachable.autoType)
        && tagIdSet.size >= reachable.tagIds.size) break;
    }
    return { category_id: categoryId, person_id: personId, auto_type: autoType, tag_ids: Array.from(tagIdSet) };
  };
}

// Validation
function validateKeyword(keyword, matchType) {
  const value = requireNonEmptyString(keyword, 'keyword');
  const normalized = normalizeRuleText(value).replace(/[^a-z0-9]/g, '');
  const minimum = matchType === 'CONTAINS' ? 3 : 2;
  if (normalized.length < minimum || isGenericKeyword(value)) {
    throw createHttpError(400,
      `A palavra-chave é demasiado genérica: usa pelo menos ${minimum} caracteres e um termo específico.`);
  }
  return value;
}

function validateCreatePayload(payload) {
  requirePlainObject(payload);
  const categoryId = optionalId(payload.category_id, 'category_id');
  const personId = optionalId(payload.person_id, 'person_id');
  const accountId = optionalId(payload.account_id, 'account_id');
  const tagIds = payload.tag_ids !== undefined ? tagService.assertTagIdsExist(payload.tag_ids) : [];
  assertRelationsExist(categoryId, personId, accountId);

  const matchType = requireEnum(payload.match_type || 'CONTAINS', MATCH_TYPES, 'match_type');
  return {
    keyword: validateKeyword(payload.keyword, matchType),
    match_type: matchType,
    category_id: categoryId,
    person_id: personId,
    auto_type: payload.auto_type ? requireEnum(payload.auto_type, AUTO_TYPES, 'auto_type') : null,
    account_id: accountId,
    priority: payload.priority !== undefined ? requireIntegerInRange(payload.priority, 'priority', -1000, 1000) : 10,
    is_active: payload.is_active !== undefined ? (payload.is_active ? 1 : 0) : 1,
    tag_ids: tagIds
  };
}

function validateUpdatePayload(existing, payload) {
  requirePlainObject(payload);
  const categoryId = payload.category_id !== undefined
    ? optionalId(payload.category_id, 'category_id')
    : existing.category_id;
  const personId = payload.person_id !== undefined
    ? optionalId(payload.person_id, 'person_id')
    : existing.person_id;
  const accountId = payload.account_id !== undefined
    ? optionalId(payload.account_id, 'account_id')
    : existing.account_id;
  const tagIds = payload.tag_ids !== undefined
    ? tagService.assertTagIdsExist(payload.tag_ids)
    : undefined;

  assertRelationsExist(categoryId, personId, accountId);

  const matchType = payload.match_type !== undefined
    ? requireEnum(payload.match_type, MATCH_TYPES, 'match_type')
    : existing.match_type;
  return {
    keyword: validateKeyword(
      payload.keyword !== undefined ? payload.keyword : existing.keyword, matchType),
    match_type: matchType,
    category_id: categoryId,
    person_id: personId,
    auto_type: payload.auto_type !== undefined
      ? (payload.auto_type ? requireEnum(payload.auto_type, AUTO_TYPES, 'auto_type') : null)
      : existing.auto_type,
    account_id: accountId,
    priority: payload.priority !== undefined ? requireIntegerInRange(payload.priority, 'priority', -1000, 1000) : existing.priority,
    is_active: payload.is_active !== undefined ? (payload.is_active ? 1 : 0) : existing.is_active,
    tag_ids: tagIds
  };
}

// Main Logic
export function listRules() {
  return ruleRepo.findAll();
}

export function createRule(payload) {
  const validData = validateCreatePayload(payload);
  return ruleRepo.create(validData);
}

export function updateRule(id, payload) {
  const existing = ruleRepo.findById(id);
  if (!existing) {
    throw createHttpError(404, 'Regra não encontrada.');
  }

  const validData = validateUpdatePayload(existing, payload);
  return ruleRepo.update(id, validData);
}

export function deleteRule(id) {
  const existing = ruleRepo.findById(id);
  if (!existing) {
    throw createHttpError(404, 'Regra não encontrada.');
  }
  ruleRepo.remove(id);
}

export function matchRuleForMovement(description, accountId) {
  return createRuleMatcher()(description, accountId);
}

export function applyRulesToUncategorized() {
  const transactions = transactionRepo.findAllForRulesApplication();
  const matchRule = createRuleMatcher();
  const db = getDatabase();

  return db.transaction(() => {
    let updatedCount = 0;
    let tagsAdded = 0;
    const snapshot = [];

    for (const tx of transactions) {
      const match = matchRule(tx.description, tx.account_id);

      // Só preencher vazios: categoria/pessoa em falta e tags novas.
      // O tipo nunca está vazio — sobrescrevê-lo apagava escolhas manuais
      // (auto_type continua a aplicar-se a movimentos novos/importados).
      const nextCategoryId = tx.category_id ?? match.category_id;
      const nextPersonId = tx.person_id ?? match.person_id;

      const fieldsChanged =
        nextCategoryId !== tx.category_id ||
        nextPersonId !== tx.person_id;
      const existingTagIds = db.prepare(
        'SELECT tag_id FROM transaction_tags WHERE transaction_id = ?').all(tx.id).map((r) => r.tag_id);
      const newTagIds = match.tag_ids.filter((id) => !existingTagIds.includes(id));

      if (!fieldsChanged && !newTagIds.length) continue;
      snapshot.push({
        transaction_id: tx.id, category_id: tx.category_id,
        person_id: tx.person_id, type: tx.type, tag_ids: existingTagIds,
        is_locked: tx.is_locked, classification_source: tx.classification_source,
        review_status: tx.review_status
      });

      if (fieldsChanged) {
        transactionRepo.updateRuleTargets(tx.id, {
          category_id: nextCategoryId,
          person_id: nextPersonId,
          type: tx.type
        });
      }
      tagsAdded += tagRepo.addTagsToTransaction(tx.id, newTagIds);
      updatedCount += 1;
    }

    let batchId = null;
    if (snapshot.length) {
      const audit = db.prepare(
        "INSERT INTO audit_log (action, entity, details, after_json) VALUES ('RULES_APPLY', 'transaction', ?, ?)"
      ).run(JSON.stringify({ snapshot }),
        JSON.stringify(captureAfterState(db, snapshot.map((x) => x.transaction_id))));
      batchId = Number(audit.lastInsertRowid);
    }
    return { checked: transactions.length, updated: updatedCount, tagsAdded, batch_id: batchId };
  })();
}