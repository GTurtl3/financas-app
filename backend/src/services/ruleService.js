// Imports
import * as ruleRepo from '../repositories/ruleRepository.js';
import * as categoryRepo from '../repositories/categoryRepository.js';
import * as accountRepo from '../repositories/accountRepository.js';
import * as transactionRepo from '../repositories/transactionRepository.js';
import {
  createHttpError,
  requireEnum,
  requireInteger,
  requireNonEmptyString
} from '../utils/validation.js';

// Variables
const MATCH_TYPES = ['CONTAINS', 'EXACT', 'STARTS_WITH'];
const AUTO_TYPES = ['EXPENSE', 'INCOME', 'TRANSFER', 'REFUND', 'DEBT_SETTLEMENT'];

// Helper Methods
function assertRelationsExist(categoryId, accountId) {
  if (categoryId !== null && categoryId !== undefined && !categoryRepo.findById(categoryId)) {
    throw createHttpError(400, 'A categoria indicada não existe.');
  }
  if (accountId !== null && accountId !== undefined && !accountRepo.findById(accountId)) {
    throw createHttpError(400, 'A conta indicada não existe.');
  }
}

function doesTextMatchRule(description, rule) {
  const text = (description || '').toLowerCase().trim();
  const keyword = rule.keyword.toLowerCase().trim();

  if (rule.match_type === 'EXACT') return text === keyword;
  if (rule.match_type === 'STARTS_WITH') return text.startsWith(keyword);
  return text.includes(keyword);
}

// Validation
function validateCreatePayload(payload) {
  const categoryId = payload.category_id ?? null;
  const accountId = payload.account_id ?? null;
  assertRelationsExist(categoryId, accountId);

  return {
    keyword: requireNonEmptyString(payload.keyword, 'keyword'),
    match_type: requireEnum(payload.match_type || 'CONTAINS', MATCH_TYPES, 'match_type'),
    category_id: categoryId,
    auto_type: payload.auto_type ? requireEnum(payload.auto_type, AUTO_TYPES, 'auto_type') : null,
    account_id: accountId,
    priority: payload.priority !== undefined ? requireInteger(payload.priority, 'priority') : 10,
    is_active: payload.is_active !== undefined ? (payload.is_active ? 1 : 0) : 1
  };
}

function validateUpdatePayload(existing, payload) {
  const categoryId = payload.category_id !== undefined ? payload.category_id : existing.category_id;
  const accountId = payload.account_id !== undefined ? payload.account_id : existing.account_id;
  assertRelationsExist(categoryId, accountId);

  return {
    keyword: payload.keyword !== undefined ? requireNonEmptyString(payload.keyword, 'keyword') : existing.keyword,
    match_type: payload.match_type !== undefined
      ? requireEnum(payload.match_type, MATCH_TYPES, 'match_type')
      : existing.match_type,
    category_id: categoryId,
    auto_type: payload.auto_type !== undefined
      ? (payload.auto_type ? requireEnum(payload.auto_type, AUTO_TYPES, 'auto_type') : null)
      : existing.auto_type,
    account_id: accountId,
    priority: payload.priority !== undefined ? requireInteger(payload.priority, 'priority') : existing.priority,
    is_active: payload.is_active !== undefined ? (payload.is_active ? 1 : 0) : existing.is_active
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
  const activeRules = ruleRepo.findActive();

  for (const rule of activeRules) {
    const appliesToAccount = rule.account_id === null || rule.account_id === accountId;
    if (appliesToAccount && doesTextMatchRule(description, rule)) {
      return {
        category_id: rule.category_id,
        auto_type: rule.auto_type
      };
    }
  }

  return { category_id: null, auto_type: null };
}

export function applyRulesToUncategorized() {
  const uncategorized = transactionRepo.findUncategorized();
  let updatedCount = 0;

  for (const tx of uncategorized) {
    const match = matchRuleForMovement(tx.description, tx.account_id);
    if (match.category_id || match.auto_type) {
      transactionRepo.updateCategoryAndType(
        tx.id,
        match.category_id ?? tx.category_id,
        match.auto_type ?? tx.type
      );
      updatedCount += 1;
    }
  }

  return { checked: uncategorized.length, updated: updatedCount };
}