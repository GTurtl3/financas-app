// Imports
import * as accountRepo from '../repositories/accountRepository.js';
import {
  createHttpError,
  isSqliteUniqueError,
  requireEnum,
  requireInteger,
  requireNonEmptyString,
  requirePlainObject
} from '../utils/validation.js';

// Variables
const ACCOUNT_TYPES = ['BANK', 'REVOLUT', 'CASH', 'CARD', 'OTHER'];
const PARSER_TYPES = ['SANTANDER', 'REVOLUT', 'MANUAL', 'GENERIC'];

// Validation
function validateCurrency(value) {
  if (typeof value !== 'string') throw createHttpError(400, 'Moeda inválida (usa código ISO, ex.: EUR).');
  const currency = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw createHttpError(400, 'Moeda inválida (usa código ISO, ex.: EUR).');
  return currency;
}
function validateCreatePayload(payload) {
  requirePlainObject(payload);
  return {
    name: requireNonEmptyString(payload.name, 'name'),
    type: requireEnum(payload.type, ACCOUNT_TYPES, 'type'),
    parser_type: requireEnum(payload.parser_type || 'MANUAL', PARSER_TYPES, 'parser_type'),
    initial_balance: payload.initial_balance !== undefined
      ? requireInteger(payload.initial_balance, 'initial_balance')
      : 0,
    currency: validateCurrency(payload.currency || 'EUR')
  };
}

function validateUpdatePayload(existing, payload) {
  requirePlainObject(payload);
  return {
    name: payload.name !== undefined ? requireNonEmptyString(payload.name, 'name') : existing.name,
    type: payload.type !== undefined ? requireEnum(payload.type, ACCOUNT_TYPES, 'type') : existing.type,
    parser_type: payload.parser_type !== undefined
      ? requireEnum(payload.parser_type, PARSER_TYPES, 'parser_type')
      : existing.parser_type,
    initial_balance: payload.initial_balance !== undefined
      ? requireInteger(payload.initial_balance, 'initial_balance')
      : existing.initial_balance,
    is_active: payload.is_active !== undefined ? (payload.is_active ? 1 : 0) : existing.is_active,
    currency: payload.currency !== undefined ? validateCurrency(payload.currency) : (existing.currency || 'EUR')
  };
}

// Main Logic
export function listAccounts() {
  return accountRepo.findAllWithBalance();
}

export function getAccountById(id) {
  const account = accountRepo.findByIdWithBalance(id);
  if (!account) {
    throw createHttpError(404, 'Conta não encontrada.');
  }
  return account;
}

export function createAccount(payload) {
  const validData = validateCreatePayload(payload);
  try {
    return accountRepo.create(validData);
  } catch (error) {
    if (isSqliteUniqueError(error)) {
      throw createHttpError(409, 'Já existe uma conta com esse nome.');
    }
    throw error;
  }
}

export function updateAccount(id, payload) {
  const existing = accountRepo.findById(id);
  if (!existing) {
    throw createHttpError(404, 'Conta não encontrada.');
  }

  const validData = validateUpdatePayload(existing, payload);
  try {
    return accountRepo.update(id, validData);
  } catch (error) {
    if (isSqliteUniqueError(error)) {
      throw createHttpError(409, 'Já existe outra conta com esse nome.');
    }
    throw error;
  }
}

export function deleteAccount(id) {
  const existing = accountRepo.findById(id);
  if (!existing) {
    throw createHttpError(404, 'Conta não encontrada.');
  }

  const txCount = accountRepo.countTransactions(id);
  if (txCount > 0) {
    throw createHttpError(409, 'Não é possível eliminar uma conta com movimentos associados. Desativa-a em alternativa.');
  }

  accountRepo.remove(id);
}