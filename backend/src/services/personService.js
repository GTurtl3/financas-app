// Imports
import * as personRepo from '../repositories/personRepository.js';
import * as debtRepo from '../repositories/debtRepository.js';
import * as settlementRepo from '../repositories/settlementRepository.js';
import * as transactionRepo from '../repositories/transactionRepository.js';
import {
  createHttpError,
  isSqliteUniqueError,
  requireNonEmptyString
} from '../utils/validation.js';

// Helper Methods
function normalizeForMatch(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractKeywords(person) {
  const raw = person.match_keywords && person.match_keywords.trim().length > 0
    ? person.match_keywords
    : person.name;

  return raw
    .split(',')
    .map(normalizeForMatch)
    .filter((kw) => kw.length >= 2);
}

function scoreCandidateTransaction(tx, keywords, person, openDebts) {
  const normalizedDesc = normalizeForMatch(tx.description);
  const matchedKeywords = keywords.filter((kw) => normalizedDesc.includes(kw));

  if (matchedKeywords.length === 0) {
    return null;
  }

  let score = 60;
  const reasons = [`Palavra-chave encontrada: "${matchedKeywords[0]}"`];

  const expectedIncoming = person.net_balance > 0;
  const expectedOutgoing = person.net_balance < 0;

  if ((expectedIncoming && tx.amount > 0) || (expectedOutgoing && tx.amount < 0)) {
    score += 20;
    reasons.push('Sentido compatível com o saldo pendente');
  }

  const absTx = Math.abs(tx.amount);
  const absBalance = Math.abs(person.net_balance);
  const matchesSingleDebt = openDebts.some((d) => d.amount === absTx);

  if (absBalance > 0 && absTx === absBalance) {
    score += 30;
    reasons.push('Valor exato do saldo líquido');
  } else if (matchesSingleDebt) {
    score += 25;
    reasons.push('Valor exato de uma dívida em aberto');
  } else if (absBalance > 0 && absTx < absBalance) {
    score += 10;
    reasons.push('Valor compatível com acerto parcial');
  }

  return {
    ...tx,
    match_score: score,
    match_reasons: reasons
  };
}

// Validation
function validatePersonPayload(payload, existing = null) {
  return {
    name: payload.name !== undefined
      ? requireNonEmptyString(payload.name, 'name')
      : existing.name,
    match_keywords: payload.match_keywords !== undefined
      ? (payload.match_keywords ? String(payload.match_keywords).trim() : null)
      : existing?.match_keywords ?? null,
    notes: payload.notes !== undefined
      ? (payload.notes ? String(payload.notes).trim() : null)
      : existing?.notes ?? null
  };
}

// Main Logic
export function listPeople() {
  return personRepo.findAllWithBalances();
}

export function getSuggestedTransactionsForPerson(personId) {
  const person = personRepo.findByIdWithBalance(personId);
  if (!person) {
    throw createHttpError(404, 'Pessoa não encontrada.');
  }

  const keywords = extractKeywords(person);
  if (keywords.length === 0) {
    return [];
  }

  const candidates = transactionRepo.findUnlinkedSettlementCandidates(300);
  const openDebts = debtRepo.findAll({ personId, status: 'OPEN' })
    .concat(debtRepo.findAll({ personId, status: 'PARTIAL' }));

  return candidates
    .map((tx) => scoreCandidateTransaction(tx, keywords, person, openDebts))
    .filter(Boolean)
    .sort((a, b) => b.match_score - a.match_score || b.date.localeCompare(a.date))
    .slice(0, 10);
}

export function getPersonDetails(id) {
  const person = personRepo.findByIdWithBalance(id);
  if (!person) {
    throw createHttpError(404, 'Pessoa não encontrada.');
  }

  const debts = debtRepo.findAll({ personId: id });
  const settlements = settlementRepo.findByPerson(id);
  const suggested_transactions = getSuggestedTransactionsForPerson(id);

  return {
    ...person,
    debts,
    settlements,
    suggested_transactions
  };
}

export function createPerson(payload) {
  const validData = validatePersonPayload(payload);
  try {
    return personRepo.create(validData);
  } catch (error) {
    if (isSqliteUniqueError(error)) {
      throw createHttpError(409, 'Já existe uma pessoa com esse nome.');
    }
    throw error;
  }
}

export function updatePerson(id, payload) {
  const existing = personRepo.findById(id);
  if (!existing) {
    throw createHttpError(404, 'Pessoa não encontrada.');
  }

  const validData = validatePersonPayload(payload, existing);
  try {
    return personRepo.update(id, validData);
  } catch (error) {
    if (isSqliteUniqueError(error)) {
      throw createHttpError(409, 'Já existe outra pessoa com esse nome.');
    }
    throw error;
  }
}

export function deletePerson(id) {
  const existing = personRepo.findById(id);
  if (!existing) {
    throw createHttpError(404, 'Pessoa não encontrada.');
  }
  personRepo.remove(id);
}