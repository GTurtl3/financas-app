// Validação de payloads de movimento: criar/atualizar, relações e
// ligação manual (ADR 006). Extraído de transactionService.js sem
// mudança de comportamento.
import * as transactionRepo from '../../repositories/transactionRepository.js';
import * as accountRepo from '../../repositories/accountRepository.js';
import * as categoryRepo from '../../repositories/categoryRepository.js';
import * as personRepo from '../../repositories/personRepository.js';
import { matchRuleForMovement } from '../ruleService.js';
import * as tagService from '../tagService.js';
import {
  createHttpError,
  requireEnum,
  requireInteger,
  requireNonEmptyString,
  optionalId,
  optionalString,
  requirePlainObject,
  requirePositiveInteger,
  requireValidDate
} from '../../utils/validation.js';

export const TRANSACTION_TYPES = ['EXPENSE', 'INCOME', 'TRANSFER', 'REFUND', 'DEBT_SETTLEMENT'];

export function assertRelationsExist(accountId, categoryId, personId) {
  if (!accountRepo.findById(accountId)) {
    throw createHttpError(400, 'A conta indicada não existe.');
  }
  if (categoryId !== null && categoryId !== undefined && !categoryRepo.findById(categoryId)) {
    throw createHttpError(400, 'A categoria indicada não existe.');
  }
  if (personId !== null && personId !== undefined && !personRepo.findById(personId)) {
    throw createHttpError(400, 'O perfil (Pessoa/Entidade) indicado não existe.');
  }
}

function inferDefaultType(amount) {
  return amount < 0 ? 'EXPENSE' : 'INCOME';
}

export function parseOptionalId(rawValue, fieldName) {
  if (rawValue === null || rawValue === undefined || rawValue === '') {
    return null;
  }
  return requirePositiveInteger(Number(rawValue), fieldName);
}

// Validation
// Ligação manual tem de ser um par válido: existe, sinais opostos, mesmo
// valor absoluto e o alvo não está ligado a outro movimento.
function validateLinkedId(linkedId, { amount, selfId = null } = {}) {
  if (linkedId === null || linkedId === undefined) return null;
  const id = optionalId(linkedId, 'linked_transaction_id');
  if (selfId !== null && id === selfId) {
    throw createHttpError(400, 'Não é possível ligar um movimento a si próprio.');
  }
  const target = transactionRepo.findById(id);
  if (!target) throw createHttpError(400, 'O movimento ligado indicado não existe.');
  if (target.linked_transaction_id && target.linked_transaction_id !== selfId) {
    throw createHttpError(400, 'O movimento indicado já está ligado a outro.');
  }
  if (amount !== undefined && (Math.sign(target.amount) === Math.sign(amount)
    || Math.abs(target.amount) !== Math.abs(amount))) {
    throw createHttpError(400, 'Movimentos ligados devem ter sinais opostos e o mesmo valor absoluto.');
  }
  return id;
}

export function validateCreatePayload(payload) {
  requirePlainObject(payload);
  const accountId = requirePositiveInteger(payload.account_id, 'account_id');
  const amount = requireInteger(payload.amount, 'amount');
  if (amount === 0) {
    throw createHttpError(400, 'O valor do movimento não pode ser zero.');
  }

  const description = requireNonEmptyString(payload.description, 'description');
  const date = requireValidDate(payload.date, 'date');
  const personId = parseOptionalId(payload.person_id, 'person_id');

  let categoryId = parseOptionalId(payload.category_id, 'category_id');
  let resolvedPersonId = personId;
  let type = payload.type ? requireEnum(payload.type, TRANSACTION_TYPES, 'type') : null;
  const explicitTagIds = payload.tag_ids !== undefined ? tagService.assertTagIdsExist(payload.tag_ids) : [];

  const explicitCategory = categoryId !== null;
  const ruleMatch = matchRuleForMovement(description, accountId);
  if (categoryId === null) categoryId = ruleMatch.category_id;
  if (resolvedPersonId === null) resolvedPersonId = ruleMatch.person_id;
  if (type === null) type = ruleMatch.auto_type || inferDefaultType(amount);

  const mergedTagIds = [...new Set([...explicitTagIds, ...ruleMatch.tag_ids])];
  assertRelationsExist(accountId, categoryId, resolvedPersonId);

  return {
    account_id: accountId,
    category_id: categoryId,
    person_id: resolvedPersonId,
    date,
    amount,
    description,
    notes: optionalString(payload.notes, 'notes'),
    type,
    linked_transaction_id: validateLinkedId(payload.linked_transaction_id, { amount }),
    source: 'MANUAL',
    classification_source: explicitCategory ? 'manual'
      : (categoryId ? 'rule' : 'unclassified'),
    is_locked: explicitCategory ? 1 : 0,
    tag_ids: mergedTagIds
  };
}

export function validateUpdatePayload(existing, payload) {
  requirePlainObject(payload);
  const accountId = payload.account_id !== undefined
    ? requirePositiveInteger(payload.account_id, 'account_id')
    : existing.account_id;

  const categoryId = payload.category_id !== undefined
    ? parseOptionalId(payload.category_id, 'category_id')
    : existing.category_id;

  const personId = payload.person_id !== undefined
    ? parseOptionalId(payload.person_id, 'person_id')
    : existing.person_id;

  assertRelationsExist(accountId, categoryId, personId);

  const amount = payload.amount !== undefined
    ? requireInteger(payload.amount, 'amount')
    : existing.amount;

  if (amount === 0) {
    throw createHttpError(400, 'O valor do movimento não pode ser zero.');
  }

  return {
    account_id: accountId,
    category_id: categoryId,
    person_id: personId,
    date: payload.date !== undefined ? requireValidDate(payload.date, 'date') : existing.date,
    amount,
    description: payload.description !== undefined
      ? requireNonEmptyString(payload.description, 'description')
      : existing.description,
    notes: payload.notes !== undefined ? optionalString(payload.notes, 'notes') : existing.notes,
    type: payload.type !== undefined ? requireEnum(payload.type, TRANSACTION_TYPES, 'type') : existing.type,
    linked_transaction_id: payload.linked_transaction_id !== undefined
      && payload.linked_transaction_id !== existing.linked_transaction_id
      ? validateLinkedId(payload.linked_transaction_id, { amount, selfId: existing.id })
      : existing.linked_transaction_id
  };
}
