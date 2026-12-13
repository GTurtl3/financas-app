// Imports
import * as transactionRepo from '../repositories/transactionRepository.js';
import * as accountRepo from '../repositories/accountRepository.js';
import * as categoryRepo from '../repositories/categoryRepository.js';
import { matchRuleForMovement } from './ruleService.js';
import {
  createHttpError,
  requireEnum,
  requireInteger,
  requireNonEmptyString,
  requirePositiveInteger,
  requireValidDate
} from '../utils/validation.js';

// Variables
const TRANSACTION_TYPES = ['EXPENSE', 'INCOME', 'TRANSFER', 'REFUND', 'DEBT_SETTLEMENT'];

// Helper Methods
function assertAccountAndCategory(accountId, categoryId) {
  if (!accountRepo.findById(accountId)) {
    throw createHttpError(400, 'A conta indicada não existe.');
  }
  if (categoryId !== null && categoryId !== undefined && !categoryRepo.findById(categoryId)) {
    throw createHttpError(400, 'A categoria indicada não existe.');
  }
}

function inferDefaultType(amount) {
  return amount < 0 ? 'EXPENSE' : 'INCOME';
}

function parseQueryFilters(query) {
  return {
    accountId: query.accountId ? Number(query.accountId) : null,
    categoryId: query.categoryId ? Number(query.categoryId) : null,
    type: query.type || null,
    startDate: query.startDate || null,
    endDate: query.endDate || null,
    uncategorized: query.uncategorized === 'true',
    search: query.search ? query.search.trim() : null
  };
}

// Validation
function validateCreatePayload(payload) {
  const accountId = requirePositiveInteger(payload.account_id, 'account_id');
  const amount = requireInteger(payload.amount, 'amount');
  if (amount === 0) {
    throw createHttpError(400, 'O valor do movimento não pode ser zero.');
  }

  const description = requireNonEmptyString(payload.description, 'description');
  const date = requireValidDate(payload.date, 'date');

  let categoryId = payload.category_id ?? null;
  let type = payload.type ? requireEnum(payload.type, TRANSACTION_TYPES, 'type') : null;

  if (categoryId === null || type === null) {
    const ruleMatch = matchRuleForMovement(description, accountId);
    if (categoryId === null) categoryId = ruleMatch.category_id;
    if (type === null) type = ruleMatch.auto_type || inferDefaultType(amount);
  }

  assertAccountAndCategory(accountId, categoryId);

  return {
    account_id: accountId,
    category_id: categoryId,
    date,
    amount,
    description,
    notes: payload.notes ? String(payload.notes).trim() : null,
    type,
    linked_transaction_id: payload.linked_transaction_id ?? null,
    source: 'MANUAL'
  };
}

function validateUpdatePayload(existing, payload) {
  const accountId = payload.account_id !== undefined
    ? requirePositiveInteger(payload.account_id, 'account_id')
    : existing.account_id;

  const categoryId = payload.category_id !== undefined ? payload.category_id : existing.category_id;
  assertAccountAndCategory(accountId, categoryId);

  const amount = payload.amount !== undefined
    ? requireInteger(payload.amount, 'amount')
    : existing.amount;

  if (amount === 0) {
    throw createHttpError(400, 'O valor do movimento não pode ser zero.');
  }

  return {
    account_id: accountId,
    category_id: categoryId,
    date: payload.date !== undefined ? requireValidDate(payload.date, 'date') : existing.date,
    amount,
    description: payload.description !== undefined
      ? requireNonEmptyString(payload.description, 'description')
      : existing.description,
    notes: payload.notes !== undefined ? (payload.notes ? String(payload.notes).trim() : null) : existing.notes,
    type: payload.type !== undefined ? requireEnum(payload.type, TRANSACTION_TYPES, 'type') : existing.type,
    linked_transaction_id: payload.linked_transaction_id !== undefined
      ? payload.linked_transaction_id
      : existing.linked_transaction_id
  };
}

// Main Logic
export function listTransactions(query) {
  const filters = parseQueryFilters(query);
  const limit = Math.min(Number(query.limit) || 50, 200);
  const offset = Math.max(Number(query.offset) || 0, 0);

  return transactionRepo.findAll(filters, { limit, offset });
}

export function getTransactionById(id) {
  const tx = transactionRepo.findById(id);
  if (!tx) {
    throw createHttpError(404, 'Movimento não encontrado.');
  }
  return tx;
}

export function createTransaction(payload) {
  const validData = validateCreatePayload(payload);
  return transactionRepo.create(validData);
}

export function createInternalTransfer(payload) {
  const fromAccountId = requirePositiveInteger(payload.from_account_id, 'from_account_id');
  const toAccountId = requirePositiveInteger(payload.to_account_id, 'to_account_id');

  if (fromAccountId === toAccountId) {
    throw createHttpError(400, 'A conta de origem e destino devem ser diferentes.');
  }

  assertAccountAndCategory(fromAccountId, null);
  assertAccountAndCategory(toAccountId, null);

  const amount = requirePositiveInteger(payload.amount, 'amount');
  const date = requireValidDate(payload.date, 'date');
  const description = payload.description
    ? requireNonEmptyString(payload.description, 'description')
    : 'Transferência Interna';

  return transactionRepo.createTransferPair({
    fromAccountId,
    toAccountId,
    amount,
    date,
    description,
    notes: payload.notes ? String(payload.notes).trim() : null
  });
}

export function linkTransactions(idA, idB, mode = 'TRANSFER') {
  const txA = getTransactionById(idA);
  const txB = getTransactionById(idB);

  if (txA.id === txB.id) {
    throw createHttpError(400, 'Não é possível ligar um movimento a si próprio.');
  }

  if (mode === 'REFUND') {
    const [expenseTx, refundTx] = txA.amount < 0 ? [txA, txB] : [txB, txA];
    return transactionRepo.linkPair(expenseTx.id, refundTx.id, 'EXPENSE', 'REFUND');
  }

  return transactionRepo.linkPair(txA.id, txB.id, 'TRANSFER', 'TRANSFER');
}

export function updateTransaction(id, payload) {
  const existing = getTransactionById(id);
  const validData = validateUpdatePayload(existing, payload);
  return transactionRepo.update(id, validData);
}

export function deleteTransaction(id) {
  getTransactionById(id);
  transactionRepo.remove(id);
}