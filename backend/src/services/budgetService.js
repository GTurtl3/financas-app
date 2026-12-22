// Imports
import * as budgetRepo from '../repositories/budgetRepository.js';
import * as categoryRepo from '../repositories/categoryRepository.js';
import * as tagRepo from '../repositories/tagRepository.js';
import {
  createHttpError,
  optionalId,
  requirePlainObject,
  requirePositiveInteger
} from '../utils/validation.js';
import { BASE_CURRENCY, multiCurrencyWarning } from '../utils/currency.js';

// Helper Methods
function parseOptionalId(raw, field) {
  return optionalId(raw, field);
}

function validateBudget(payload, existing = {}) {
  requirePlainObject(payload);
  const data = {
    category_id: payload.category_id !== undefined
      ? parseOptionalId(payload.category_id, 'category_id')
      : (existing.category_id ?? null),
    tag_id: payload.tag_id !== undefined
      ? parseOptionalId(payload.tag_id, 'tag_id')
      : (existing.tag_id ?? null),
    monthly_limit: payload.monthly_limit !== undefined
      ? requirePositiveInteger(Number(payload.monthly_limit), 'monthly_limit')
      : existing.monthly_limit,
    rollover_enabled: payload.rollover_enabled !== undefined
      ? (payload.rollover_enabled ? 1 : 0)
      : (existing.rollover_enabled ?? 0)
  };

  if (Boolean(data.category_id) === Boolean(data.tag_id)) {
    throw createHttpError(400, 'Indica exatamente uma categoria ou uma tag.');
  }
  if (!data.monthly_limit) {
    throw createHttpError(400, 'O limite mensal é obrigatório e tem de ser positivo.');
  }
  if (data.category_id && !categoryRepo.findById(data.category_id)) {
    throw createHttpError(400, 'A categoria indicada não existe.');
  }
  if (data.tag_id && !tagRepo.findById(data.tag_id)) {
    throw createHttpError(400, 'A tag indicada não existe.');
  }
  return data;
}

export function previousMonth(month) {
  const [y, m] = month.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 2, 1));
  return dt.toISOString().slice(0, 7);
}

export function daysLeftInMonth(month, today = new Date()) {
  const [y, m] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const currentMonth = today.toISOString().slice(0, 7);
  if (month < currentMonth) return 0;
  if (month > currentMonth) return lastDay;
  return lastDay - today.getUTCDate() + 1;
}

// Main Logic
export function listBudgets() {
  return budgetRepo.findAll();
}

export function createBudget(payload) {
  const data = validateBudget(payload);
  const duplicate = data.category_id
    ? budgetRepo.findByCategoryId(data.category_id)
    : budgetRepo.findByTagId(data.tag_id);
  if (duplicate) {
    throw createHttpError(409, 'Já existe um orçamento para esta categoria/tag.');
  }
  return budgetRepo.create(data);
}

export function updateBudget(id, payload) {
  const existing = budgetRepo.findById(id);
  if (!existing) throw createHttpError(404, 'Orçamento não encontrado.');
  const data = validateBudget(payload, existing);
  const duplicate = data.category_id
    ? budgetRepo.findByCategoryId(data.category_id)
    : budgetRepo.findByTagId(data.tag_id);
  if (duplicate && duplicate.id !== id) {
    throw createHttpError(409, 'Já existe um orçamento para esta categoria/tag.');
  }
  return budgetRepo.update(id, data);
}

export function deleteBudget(id) {
  if (!budgetRepo.findById(id)) throw createHttpError(404, 'Orçamento não encontrado.');
  budgetRepo.remove(id);
}

export function budgetStatus(monthInput) {
  const today = new Date();
  const month = monthInput || today.toISOString().slice(0, 7);
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw createHttpError(400, 'Mês inválido (usa YYYY-MM).');
  }
  const daysLeft = daysLeftInMonth(month, today);
  const prev = previousMonth(month);

  const items = budgetRepo.findAll().map((budget) => {
    const spentByCurrency = budgetRepo.spentByCurrencyInMonth({
      categoryId: budget.category_id,
      tagId: budget.tag_id,
      month
    });
    const spent = spentByCurrency[BASE_CURRENCY] || 0;
    let rollover = 0;
    if (budget.rollover_enabled) {
      const spentPrev = budgetRepo.spentInMonth({
        categoryId: budget.category_id,
        tagId: budget.tag_id,
        month: prev
      });
      rollover = budget.monthly_limit - spentPrev;
    }
    const effectiveLimit = budget.monthly_limit + rollover;
    const remaining = effectiveLimit - spent;
    const percent = effectiveLimit > 0
      ? Math.round((spent / effectiveLimit) * 1000) / 10
      : (spent > 0 ? 100 : 0);
    const alert = percent >= 100 ? 'EXCEEDED' : percent >= 80 ? 'WARNING' : 'OK';
    return {
      ...budget,
      name: budget.category_name || (budget.tag_name ? `#${budget.tag_name}` : ''),
      month,
      spent,
      spent_by_currency: spentByCurrency,
      currency: BASE_CURRENCY,
      multi_currency_warning: multiCurrencyWarning(spentByCurrency),
      rollover,
      effective_limit: effectiveLimit,
      remaining,
      percent,
      alert,
      days_left: daysLeft,
      daily_allowance: daysLeft > 0 ? Math.floor(Math.max(remaining, 0) / daysLeft) : 0
    };
  });

  return { month, days_left: daysLeft, items };
}
