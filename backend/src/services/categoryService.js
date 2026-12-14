// Imports
import * as categoryRepo from '../repositories/categoryRepository.js';
import {
  createHttpError,
  isSqliteUniqueError,
  requireEnum,
  requireNonEmptyString
} from '../utils/validation.js';

// Variables
const CATEGORY_TYPES = ['EXPENSE', 'INCOME', 'BOTH'];

// Validation
function validateCreatePayload(payload) {
  return {
    name: requireNonEmptyString(payload.name, 'name'),
    type: requireEnum(payload.type, CATEGORY_TYPES, 'type'),
    color: payload.color ? requireNonEmptyString(payload.color, 'color') : '#64748B',
    icon: payload.icon ? requireNonEmptyString(payload.icon, 'icon') : 'tag'
  };
}

function validateUpdatePayload(existing, payload) {
  return {
    name: payload.name !== undefined ? requireNonEmptyString(payload.name, 'name') : existing.name,
    type: payload.type !== undefined ? requireEnum(payload.type, CATEGORY_TYPES, 'type') : existing.type,
    color: payload.color !== undefined ? requireNonEmptyString(payload.color, 'color') : existing.color,
    icon: payload.icon !== undefined ? requireNonEmptyString(payload.icon, 'icon') : existing.icon
  };
}

// Main Logic
export function listCategories(typeFilter) {
  if (typeFilter) {
    requireEnum(typeFilter, CATEGORY_TYPES, 'type');
  }
  return categoryRepo.findAll(typeFilter);
}

export function createCategory(payload) {
  const validData = validateCreatePayload(payload);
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