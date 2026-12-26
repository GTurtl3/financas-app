// Imports
import { getDatabase } from '../db/database.js';
import * as debtRepo from '../repositories/debtRepository.js';
import * as settlementRepo from '../repositories/settlementRepository.js';
import * as personRepo from '../repositories/personRepository.js';
import * as transactionRepo from '../repositories/transactionRepository.js';
import * as accountRepo from '../repositories/accountRepository.js';
import {
  createHttpError,
  isPlainObject,
  optionalId,
  optionalString,
  requireEnum,
  requireNonEmptyString,
  requirePlainObject,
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

function resolveBankTransferSettlement({ transactionId, amount, direction, personId = null }) {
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
  // Um par TRANSFER/REFUND ligado não pode virar acerto: destruía a ligação
  // e o tipo do outro lado. Desligar primeiro é decisão explícita do utilizador.
  if (tx.linked_transaction_id || tx.type === 'TRANSFER' || tx.type === 'REFUND') {
    throw createHttpError(400, 'Este movimento faz parte de um par ligado (transferência/reembolso) e não pode ser usado como acerto.');
  }
  if (personId !== null && tx.person_id && tx.person_id !== personId) {
    throw createHttpError(400, 'A transação bancária está associada a outra pessoa.');
  }

  const originalType = tx.type === 'DEBT_SETTLEMENT'
    ? (settlementRepo.originalTypeForTransaction(transactionId) || tx.type)
    : tx.type;
  return { transactionId, direction: resolvedDirection, date: tx.date, originalType };
}

function applyBankSettlementType(resolved) {
  if (resolved.transactionId) transactionRepo.updateType(resolved.transactionId, 'DEBT_SETTLEMENT');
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
      person_id: person.id,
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
export function listDebts(query = {}) {
  requirePlainObject(query, 'query');
  return debtRepo.findAll({
    personId: query.personId ? optionalId(query.personId, 'personId') : null,
    status: query.status ? requireEnum(query.status, ['OPEN', 'PARTIAL', 'SETTLED'], 'status') : null,
    direction: query.direction ? requireEnum(query.direction, DEBT_DIRECTIONS, 'direction') : null,
    transactionId: query.transactionId ? optionalId(query.transactionId, 'transactionId') : null
  });
}

export function createAvulsaDebt(payload) {
  requirePlainObject(payload);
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
  requirePlainObject(payload);
  const transactionId = requirePositiveInteger(payload.transaction_id, 'transaction_id');
  const tx = transactionRepo.findById(transactionId);
  if (!tx) {
    throw createHttpError(404, 'Transação não encontrada.');
  }

  if (!Array.isArray(payload.splits) || payload.splits.length === 0 || payload.splits.length > 100) {
    throw createHttpError(400, 'Indica entre 1 e 100 divisões em "splits".');
  }
  if (payload.splits.some((split) => !isPlainObject(split))) {
    throw createHttpError(400, 'Cada divisão em "splits" deve ser um objeto.');
  }
  if (['TRANSFER', 'REFUND', 'DEBT_SETTLEMENT'].includes(tx.type) || tx.linked_transaction_id) {
    throw createHttpError(400, 'Movimentos de transferência, reembolso ou acerto não podem ser divididos em dívidas.');
  }

  const defaultDirection = tx.amount < 0 ? 'OWED_TO_ME' : 'I_OWE';
  for (const split of payload.splits) {
    if (split.direction && requireEnum(split.direction, DEBT_DIRECTIONS, 'direction') !== defaultDirection) {
      throw createHttpError(400, 'A direção da divisão não corresponde ao sinal do movimento.');
    }
  }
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
  requirePlainObject(payload);
  const existing = debtRepo.findById(id);
  if (!existing) {
    throw createHttpError(404, 'Dívida não encontrada.');
  }

  const nextDirection = payload.direction ? requireEnum(payload.direction, DEBT_DIRECTIONS, 'direction') : existing.direction;
  const nextAmount = payload.amount !== undefined ? requirePositiveInteger(payload.amount, 'amount') : existing.amount;
  const settled = settlementRepo.sumForDebt(id);
  if (nextAmount < settled) {
    throw createHttpError(400, 'O valor da dívida não pode ficar abaixo do já acertado.');
  }
  if (nextDirection !== existing.direction && settled > 0) {
    throw createHttpError(400, 'Não é possível mudar a direção de uma dívida com acertos registados.');
  }
  if (existing.transaction_id) {
    const tx = transactionRepo.findById(existing.transaction_id);
    if (tx) {
      const others = debtRepo.sumForTransaction(existing.transaction_id) - existing.amount;
      if (others + nextAmount > Math.abs(tx.amount)) {
        throw createHttpError(400, 'O valor excede o montante do movimento dividido.');
      }
      const expected = tx.amount < 0 ? 'OWED_TO_ME' : 'I_OWE';
      if (nextDirection !== expected) {
        throw createHttpError(400, 'A direção não corresponde ao sinal do movimento dividido.');
      }
    }
  }

  const updated = debtRepo.update(id, {
    direction: nextDirection,
    amount: nextAmount,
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
  if (settlementRepo.countForDebt(id) > 0) {
    throw createHttpError(409, 'Esta dívida tem acertos registados. Apaga primeiro os acertos.');
  }
  debtRepo.remove(id);
}

export function createSettlement(payload) {
  requirePlainObject(payload);
  const personId = requirePositiveInteger(payload.person_id, 'person_id');
  const person = assertPersonExists(personId);

  const paymentMethod = requireEnum(payload.payment_method, PAYMENT_METHODS, 'payment_method');
  const amount = requirePositiveInteger(payload.amount, 'amount');
  const debtId = optionalId(payload.debt_id, 'debt_id');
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
        direction: requestedDirection,
        personId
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
    if (paymentMethod === 'BANK_TRANSFER') applyBankSettlementType(resolved);

    const settlement = settlementRepo.create({
      person_id: personId,
      debt_id: debtId,
      transaction_id: resolved.transactionId,
      direction: resolved.direction,
      payment_method: paymentMethod,
      amount,
      date: payload.date ? requireValidDate(payload.date, 'date') : resolved.date,
      notes: optionalString(payload.notes, 'notes'),
      original_transaction_type: resolved.originalType || null
    });

    syncDebtStatus(debtId);
    return settlement;
  });

  return runSettlement();
}

export function createBulkSettlements(payload) {
  requirePlainObject(payload);
  const personId = requirePositiveInteger(payload.person_id, 'person_id');
  assertPersonExists(personId);

  if (!Array.isArray(payload.transactionIds) || payload.transactionIds.length === 0) {
    throw createHttpError(400, 'Indica pelo menos um ID em "transactionIds".');
  }
  if (payload.transactionIds.length > 10000) {
    throw createHttpError(400, 'O máximo permitido por lote é de 10000 acertos.');
  }

  const uniqueTxIds = [...new Set(payload.transactionIds.map((id) => optionalId(id, 'transactionIds')))];
  const db = getDatabase();

  // Lote parcial: um movimento inelegível (par ligado, já alocado, de
  // outra pessoa) é reportado em skipped, não faz rollback dos restantes.
  const { inserted, skipped } = db.transaction(() => {
    const created = [];
    const skippedItems = [];
    for (const txId of uniqueTxIds) {
      const tx = transactionRepo.findById(txId);
      if (!tx) {
        skippedItems.push({ transaction_id: txId, reason: 'not_found' });
        continue;
      }
      const alreadyAllocated = settlementRepo.sumAllocatedForTransaction(txId);
      const remainingAmount = Math.abs(tx.amount) - alreadyAllocated;
      if (remainingAmount <= 0) {
        skippedItems.push({ transaction_id: txId, reason: 'already_allocated' });
        continue;
      }
      let resolved;
      try {
        resolved = resolveBankTransferSettlement({
          transactionId: txId,
          amount: remainingAmount,
          direction: tx.amount > 0 ? 'PAID_ME' : 'I_PAID',
          personId
        });
      } catch (error) {
        skippedItems.push({ transaction_id: txId, reason: error.message });
        continue;
      }
      applyBankSettlementType(resolved);
      // Associação direta ao perfil: sem isto o movimento não aparecia
      // nos movimentos associados da pessoa.
      transactionRepo.assignPersonToTransactions(personId, [txId]);
      created.push(settlementRepo.create({
        person_id: personId,
        debt_id: null,
        transaction_id: resolved.transactionId,
        direction: resolved.direction,
        payment_method: 'BANK_TRANSFER',
        amount: remainingAmount,
        date: resolved.date,
        notes: 'Acerto associado em lote',
        original_transaction_type: resolved.originalType || null
      }));
    }
    return { inserted: created, skipped: skippedItems };
  })();

  return {
    createdCount: inserted.length,
    skippedCount: skipped.length,
    skipped,
    settlements: inserted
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
        } else if (tx && tx.type === 'DEBT_SETTLEMENT') {
          // Repor o tipo que o movimento tinha antes do acerto (guardado
          // no acerto); legado sem registo cai para despesa/receita.
          const original = settlement.original_transaction_type
            && settlement.original_transaction_type !== 'DEBT_SETTLEMENT'
            ? settlement.original_transaction_type
            : (tx.amount < 0 ? 'EXPENSE' : 'INCOME');
          transactionRepo.updateType(tx.id, original);
        }
      }
    }
  });

  runDelete();
}