// Imports
import * as categoryRepo from '../repositories/categoryRepository.js';
import {
  createHttpError,
  isSqliteUniqueError,
  requireEnum,
  requireHexColor,
  requireIconName,
  requireNonEmptyString,
  requirePlainObject
} from '../utils/validation.js';

// Variables
const CATEGORY_TYPES = ['EXPENSE', 'INCOME', 'BOTH'];

// Validation
function validateCreatePayload(payload) {
  requirePlainObject(payload);
  return {
    name: requireNonEmptyString(payload.name, 'name'),
    type: requireEnum(payload.type, CATEGORY_TYPES, 'type'),
    color: payload.color ? requireHexColor(payload.color) : '#64748B',
    icon: payload.icon ? requireIconName(payload.icon) : 'tag'
  };
}

function validateUpdatePayload(existing, payload) {
  requirePlainObject(payload);
  return {
    name: payload.name !== undefined ? requireNonEmptyString(payload.name, 'name') : existing.name,
    type: payload.type !== undefined ? requireEnum(payload.type, CATEGORY_TYPES, 'type') : existing.type,
    color: payload.color !== undefined ? requireHexColor(payload.color) : existing.color,
    icon: payload.icon !== undefined ? requireIconName(payload.icon) : existing.icon
  };
}

// Main Logic
export function listCategories(typeFilter) {
  if (typeFilter) {
    requireEnum(typeFilter, CATEGORY_TYPES, 'type');
  }
  return categoryRepo.findAll(typeFilter);
}

const normalizeCategoryName = (name) => String(name).normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function assertNoNormalizedDuplicate(name, excludeId = null) {
  const key = normalizeCategoryName(name);
  const duplicate = categoryRepo.findAll().find((c) => c.id !== excludeId
    && normalizeCategoryName(c.name) === key);
  if (duplicate) throw createHttpError(409, 'Já existe uma categoria com esse nome.');
}

export function createCategory(payload) {
  const validData = validateCreatePayload(payload);
  assertNoNormalizedDuplicate(validData.name);
  try {
    return categoryRepo.create(validData);
  } catch (error) {
    if (isSqliteUniqueError(error)) {
      throw createHttpError(409, 'Já existe uma categoria com esse nome.');
    }
    throw error;
  }
}

export function updateCategory(id, payload) {
  const existing = categoryRepo.findById(id);
  if (!existing) {
    throw createHttpError(404, 'Categoria não encontrada.');
  }

  const validData = validateUpdatePayload(existing, payload);
  assertNoNormalizedDuplicate(validData.name, existing.id);
  try {
    return categoryRepo.update(id, validData);
  } catch (error) {
    if (isSqliteUniqueError(error)) {
      throw createHttpError(409, 'Já existe outra categoria com esse nome.');
    }
    throw error;
  }
}

export function deleteCategory(id) {
  const existing = categoryRepo.findById(id);
  if (!existing) {
    throw createHttpError(404, 'Categoria não encontrada.');
  }
  categoryRepo.remove(id);
}