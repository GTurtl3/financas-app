// Imports
import * as tagRepo from '../repositories/tagRepository.js';
import {
  createHttpError,
  isSqliteUniqueError,
  requireNonEmptyString,
  requirePositiveInteger
} from '../utils/validation.js';

// Helper Methods
function normalizeTagName(raw) {
  const cleaned = requireNonEmptyString(raw, 'name').replace(/^#+/, '').trim();
  if (!cleaned) {
    throw createHttpError(400, 'O nome da tag não pode ficar vazio.');
  }
  return cleaned;
}

// Main Logic
export function listTags() {
  return tagRepo.findAllWithUsageCount();
}

export function assertTagIdsExist(rawTagIds) {
  if (!Array.isArray(rawTagIds)) {
    throw createHttpError(400, 'O campo "tag_ids" deve ser uma lista de IDs.');
  }

  const uniqueIds = [...new Set(rawTagIds.map((id) => requirePositiveInteger(Number(id), 'tag_ids')))];
  for (const tagId of uniqueIds) {
    if (!tagRepo.findById(tagId)) {
      throw createHttpError(400, `A tag #${tagId} não existe.`);
    }
  }
  return uniqueIds;
}

export function createTag(payload) {
  const name = normalizeTagName(payload.name);
  const color = payload.color ? requireNonEmptyString(payload.color, 'color') : '#6366F1';

  if (tagRepo.findByNameCaseInsensitive(name)) {
    throw createHttpError(409, 'Já existe uma tag com esse nome.');
  }

  try {
    return tagRepo.create({ name, color });
  } catch (error) {
    if (isSqliteUniqueError(error)) {
      throw createHttpError(409, 'Já existe uma tag com esse nome.');
    }
    throw error;
  }
}

export function updateTag(id, payload) {
  const existing = tagRepo.findById(id);
  if (!existing) {
    throw createHttpError(404, 'Tag não encontrada.');
  }

  const name = payload.name !== undefined ? normalizeTagName(payload.name) : existing.name;
  const color = payload.color !== undefined ? requireNonEmptyString(payload.color, 'color') : existing.color;

  const duplicate = tagRepo.findByNameCaseInsensitive(name);
  if (duplicate && duplicate.id !== id) {
    throw createHttpError(409, 'Já existe outra tag com esse nome.');
  }

  return tagRepo.update(id, { name, color });
}

export function deleteTag(id) {
  const existing = tagRepo.findById(id);
  if (!existing) {
    throw createHttpError(404, 'Tag não encontrada.');
  }
  tagRepo.remove(id);
}