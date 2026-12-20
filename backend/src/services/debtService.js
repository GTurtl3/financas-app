// Imports
import { getDatabase } from '../db/database.js';
import * as debtRepo from '../repositories/debtRepository.js';
import * as settlementRepo from '../repositories/settlementRepository.js';
import * as personRepo from '../repositories/personRepository.js';
import * as transactionRepo from '../repositories/transactionRepository.js';
import * as accountRepo from '../repositories/accountRepository.js';
import {
  createHttpError,
  requireEnum,
  requireNonEmptyString,
  requirePositiveInteger,
  requireValidDate
} from '../utils/validation.js';

// Variables
const DEBT_DIRECTIONS = ['OWED_TO_ME', 'I_OWE'];
const SETTLEMENT_DIRECTIONS = ['I_PAID', 'PAID_ME'];
const PAYMENT_METHODS = ['BANK_TRANSFER', 'CASH'];

// Helper Methods
function assertPersonExists(personId) {
  const person = personRepo.findById(personId);
  if (!person) {
    throw createHttpError(404, 'Pessoa não encontrada.');
  }
  return person;
}

function syncDebtStatus(debtId) {
  if (!debtId) return;
  const debt = debtRepo.findById(debtId);
  if (!debt) return;

  const settled = settlementRepo.sumForDebt(debtId);
  let nextStatus = 'OPEN';
  if (settled >= debt.amount) {
    nextStatus = 'SETTLED';
  } else if (settled > 0) {
    nextStatus = 'PARTIAL';
  }

  debtRepo.updateStatus(debtId, nextStatus);
}

function validateDebtCompatibility(debtId, personId, settlementDirection, amount = null) {
  if (!debtId) return;

  const debt = debtRepo.findById(debtId);
  if (!debt) {
    throw createHttpError(404, 'Dívida associada não encontrada.');
  }
  if (debt.person_id !== personId) {
    throw createHttpError(400, 'A dívida indicada pertence a outra pessoa.');
  }
  if (debt.direction === 'OWED_TO_ME' && settlementDirection !== 'PAID_ME') {
    throw createHttpError(400, 'Uma dívida que te devem só pode ser abatida com "PAID_ME".');
  }
  if (debt.direction === 'I_OWE' && settlementDirection !== 'I_PAID') {
    throw createHttpError(400, 'Uma dívida que tu deves só pode ser abatida com "I_PAID".');
  }
  if (amount !== null && settlementRepo.sumForDebt(debtId) + amount > debt.amount) {
    throw createHttpError(400, 'O acerto excede o montante em falta da dívida.');
  }
}

function resolveBankTransferSettlement({ transactionId, amount, direction }) {
  if (!transactionId) {
    throw createHttpError(400, 'Para acertos bancários é obrigatório indicar "transaction_id".');
  }

  const tx = transactionRepo.findById(transactionId);
  if (!tx) {
    throw createHttpError(404, 'Transação bancária não encontrada.');
  }

  const expectedDirection = tx.amount > 0 ? 'PAID_ME' : 'I_PAID';
  const resolvedDirection = direction || expectedDirection;
  if (resolvedDirection !== expectedDirection) {
    throw createHttpError(400, 'O sentido do acerto não corresponde ao sinal da transação bancária.');
  }

  const alreadyAllocated = settlementRepo.sumAllocatedForTransaction(transactionId);
  if (alreadyAllocated + amount > Math.abs(tx.amount)) {
    throw createHttpError(400, 'O valor dos acertos excede o montante da transação bancária.');
  }

  transactionRepo.updateType(transactionId, 'DEBT_SETTLEMENT');
  return { transactionId, direction: resolvedDirection, date: tx.date };
}

function resolveCashSettlement({ person, amount, direction, date, reflectInCashAccount }) {
  if (!direction) {
    throw createHttpError(400, 'Indica o sentido do acerto em dinheiro ("I_PAID" ou "PAID_ME").');
  }

  let createdTxId = null;
  if (reflectInCashAccount) {
    const cashAccount = accountRepo.findActiveCashAccount();
    if (!cashAccount) {
      throw createHttpError(400, 'Nenhuma conta do tipo "Dinheiro" (CASH) ativa foi encontrada.');
    }

    const signedAmount = direction === 'PAID_ME' ? amount : -amount;
    const tx = transactionRepo.create({
      account_id: cashAccount.id,
      date,
      amount: signedAmount,
      description: `Acerto em dinheiro (${person.name})`,
      type: 'DEBT_SETTLEMENT',
      source: 'MANUAL'
    });
    createdTxId = tx.id;
  }

  return { transactionId: createdTxId, direction, date };
}

// Main Logic
export function listDebts(query) {
  return debtRepo.findAll({
    personId: query.personId ? Number(query.personId) : null,
    status: query.status || null,
    direction: query.direction || null,
    transactionId: query.transactionId ? Number(query.transactionId) : null
  });
}

export function createAvulsaDebt(payload) {
  const personId = requirePositiveInteger(payload.person_id, 'person_id');
  assertPersonExists(personId);

  return debtRepo.create({
    person_id: personId,
    transaction_id: null,
    direction: requireEnum(payload.direction, DEBT_DIRECTIONS, 'direction'),
    amount: requirePositiveInteger(payload.amount, 'amount'),
    description: requireNonEmptyString(payload.description, 'description'),
    date: requireValidDate(payload.date, 'date')
  });
}

export function splitTransaction(payload) {
  const transactionId = requirePositiveInteger(payload.transaction_id, 'transaction_id');
  const tx = transactionRepo.findById(transactionId);
  if (!tx) {
    throw createHttpError(404, 'Transação não encontrada.');
  }

  if (!Array.isArray(payload.splits) || payload.splits.length === 0) {
    throw createHttpError(400, 'Indica pelo menos uma divisão em "splits".');
  }

  const defaultDirection = tx.amount < 0 ? 'OWED_TO_ME' : 'I_OWE';
  const existingSum = debtRepo.sumForTransaction(transactionId);
  const newSum = payload.splits.reduce((acc, s) => acc + requirePositiveInteger(s.amount, 'amount'), 0);

  if (existingSum + newSum > Math.abs(tx.amount)) {
    throw createHttpError(400, 'A soma das divisões ultrapassa o valor total da transação.');
  }

  const db = getDatabase();
  const runSplit = db.transaction(() => {
    const createdDebts = [];
    for (const split of payload.splits) {
      const personId = requirePositiveInteger(split.person_id, 'person_id');
      assertPersonExists(personId);

      const debt = debtRepo.create({
        person_id: personId,
        transaction_id: transactionId,
        direction: split.direction ? requireEnum(split.direction, DEBT_DIRECTIONS, 'direction') : defaultDirection,
        amount: split.amount,
        description: split.description ? requireNonEmptyString(split.description, 'description') : tx.description,
        date: tx.date
      });
      createdDebts.push(debt);
    }
    return createdDebts;
  });

  return runSplit();
}

export function updateDebt(id, payload) {
  const existing = debtRepo.findById(id);
  if (!existing) {
    throw createHttpError(404, 'Dívida não encontrada.');
  }

  const updated = debtRepo.update(id, {
    direction: payload.direction ? requireEnum(payload.direction, DEBT_DIRECTIONS, 'direction') : existing.direction,
    amount: payload.amount !== undefined ? requirePositiveInteger(payload.amount, 'amount') : existing.amount,
    description: payload.description !== undefined
      ? requireNonEmptyString(payload.description, 'description')
      : existing.description,
    date: payload.date !== undefined ? requireValidDate(payload.date, 'date') : existing.date
  });

  syncDebtStatus(id);
  return debtRepo.findById(id) || updated;
}

export function deleteDebt(id) {
  const existing = debtRepo.findById(id);
  if (!existing) {
    throw createHttpError(404, 'Dívida não encontrada.');
  }
  debtRepo.remove(id);
}

export function createSettlement(payload) {
  const personId = requirePositiveInteger(payload.person_id, 'person_id');
  const person = assertPersonExists(personId);

  const paymentMethod = requireEnum(payload.payment_method, PAYMENT_METHODS, 'payment_method');
  const amount = requirePositiveInteger(payload.amount, 'amount');
  const debtId = payload.debt_id ? requirePositiveInteger(payload.debt_id, 'debt_id') : null;
  const requestedDirection = payload.direction
    ? requireEnum(payload.direction, SETTLEMENT_DIRECTIONS, 'direction')
    : null;

  const db = getDatabase();
  const runSettlement = db.transaction(() => {
    let resolved;
    if (paymentMethod === 'BANK_TRANSFER') {
      const txId = requirePositiveInteger(payload.transaction_id, 'transaction_id');
      resolved = resolveBankTransferSettlement({
        transactionId: txId,
        amount,
        direction: requestedDirection
      });
    } else {
      const date = requireValidDate(payload.date, 'date');
      resolved = resolveCashSettlement({
        person,
        amount,
        direction: requestedDirection,
        date,
        reflectInCashAccount: Boolean(payload.reflect_in_cash_account)
      });
    }

    validateDebtCompatibility(debtId, personId, resolved.direction, amount);

    const settlement = settlementRepo.create({
      person_id: personId,
      debt_id: debtId,
      transaction_id: resolved.transactionId,
      direction: resolved.direction,
      payment_method: paymentMethod,
      amount,
      date: payload.date ? requireValidDate(payload.date, 'date') : resolved.date,
      notes: payload.notes ? String(payload.notes).trim() : null
    });

    syncDebtStatus(debtId);
    return settlement;
  });

  return runSettlement();
}

export function createBulkSettlements(payload) {
  const personId = requirePositiveInteger(payload.person_id, 'person_id');
  assertPersonExists(personId);

  if (!Array.isArray(payload.transactionIds) || payload.transactionIds.length === 0) {
    throw createHttpError(400, 'Indica pelo menos um ID em "transactionIds".');
  }
  if (payload.transactionIds.length > 10000) {
    throw createHttpError(400, 'O máximo permitido por lote é de 10000 acertos.');
  }

  const uniqueTxIds = [...new Set(payload.transactionIds.map((id) => requirePositiveInteger(Number(id), 'transactionIds')))];
  const db = getDatabase();

  const created = db.transaction(() => {
    const inserted = [];
    for (const txId of uniqueTxIds) {
      const tx = transactionRepo.findById(txId);
      if (!tx) {
        throw createHttpError(404, `Transação #${txId} não encontrada.`);
      }

      const alreadyAllocated = settlementRepo.sumAllocatedForTransaction(txId);
      const remainingAmount = Math.abs(tx.amount) - alreadyAllocated;
      if (remainingAmount <= 0) {
        throw createHttpError(400, `A transação #${txId} já está totalmente alocada.`);
      }

      const direction = tx.amount > 0 ? 'PAID_ME' : 'I_PAID';
      const resolved = resolveBankTransferSettlement({
        transactionId: txId,
        amount: remainingAmount,
        direction
      });

      const settlement = settlementRepo.create({
        person_id: personId,
        debt_id: null,
        transaction_id: resolved.transactionId,
        direction: resolved.direction,
        payment_method: 'BANK_TRANSFER',
        amount: remainingAmount,
        date: resolved.date,
        notes: 'Acerto associado em lote'
      });
      inserted.push(settlement);
    }
    return inserted;
  })();

  return {
    createdCount: created.length,
    settlements: created
  };
}

export function deleteSettlement(id) {
  const settlement = settlementRepo.findById(id);
  if (!settlement) {
    throw createHttpError(404, 'Acerto não encontrado.');
  }

  const db = getDatabase();
  const runDelete = db.transaction(() => {
    settlementRepo.remove(id);

    if (settlement.debt_id) {
      syncDebtStatus(settlement.debt_id);
    }

    if (settlement.transaction_id) {
      const remainingLinks = settlementRepo.countForTransaction(settlement.transaction_id);
      if (remainingLinks === 0) {
        const tx = transactionRepo.findById(settlement.transaction_id);
        if (tx && settlement.payment_method === 'CASH') {
          transactionRepo.remove(tx.id);
        } else if (tx) {
          transactionRepo.updateType(tx.id, tx.amount < 0 ? 'EXPENSE' : 'INCOME');
        }
      }
    }
  });

  runDelete();
}