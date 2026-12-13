// Imports
import { getDatabase } from '../db/database.js';
import * as personRepo from '../repositories/personRepository.js';
import * as debtRepo from '../repositories/debtRepository.js';
import * as settlementRepo from '../repositories/settlementRepository.js';
import * as transactionRepo from '../repositories/transactionRepository.js';
import {
  createHttpError,
  isSqliteUniqueError,
  requireEnum,
  requireNonEmptyString,
  requirePositiveInteger
} from '../utils/validation.js';

// Variables
const PROFILE_TYPES = ['PERSON', 'ENTITY'];
const LOWER_PARTICLES = new Set(['da', 'de', 'do', 'dos', 'das', 'e']);

// Helper Methods
function normalizeForMatch(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function toTitleCase(text) {
  return String(text || '')
    .toLowerCase()
    .split(' ')
    .filter(Boolean)
    .map((word, idx) => {
      if (idx > 0 && LOWER_PARTICLES.has(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

function isOpaqueReference(text) {
  return (
    /^[0-9a-f]{8,}-e\d+$/i.test(text) ||
    /^nr\.?\s*x+\d+$/i.test(text) ||
    /^emitida$/i.test(text) ||
    text.length < 2
  );
}

function extractCandidateFromDescription(description) {
  const raw = String(description || '')
    .replace(/[\x00-\x1F\x7F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!raw) return null;

  const personMatch = raw.match(
    /^(?:trf\.?\s*mb\s*way\s+(?:para|de)|trf\.?\s*imed\.?\s+(?:para|de)|transfer[eê]ncia\s+(?:para|de)|transfer\s+(?:to|from))\s+(.+)$/i
  );
  if (personMatch) {
    const cleanedName = personMatch[1]
      .replace(/-[a-z]?\d{5,}$/i, '')
      .replace(/[*,._]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleanedName || isOpaqueReference(cleanedName)) return null;
    return { name: toTitleCase(cleanedName), suggestedType: 'PERSON' };
  }

  if (/^(imp\.selo|comiss|juros)/i.test(raw) || isOpaqueReference(raw)) {
    return null;
  }

  const entityText = raw
    .replace(/^compra\s*\*\d+\s*/i, '')
    .replace(/^pagamento\s+(?:de\s+conta\s+|serv\s+|ao\s+)?/i, '')
    .replace(/\(\d+\/\d+\)/g, ' ')
    .replace(/[*,._/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!entityText || isOpaqueReference(entityText)) return null;

  const words = entityText.split(' ').filter(Boolean);
  const takeCount = words[0].length <= 2 && words.length >= 3 ? 3 : Math.min(2, words.length);
  const entityName = toTitleCase(words.slice(0, takeCount).join(' '));

  if (isOpaqueReference(entityName)) return null;
  return { name: entityName, suggestedType: 'ENTITY' };
}

function buildExistingProfileSet(existingPeople) {
  const set = new Set();
  for (const person of existingPeople) {
    set.add(normalizeForMatch(person.name));
  }
  return set;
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

function computeActivitySummary(linkedTransactions) {
  let totalSpent = 0;
  let totalReceived = 0;

  for (const tx of linkedTransactions) {
    if (tx.amount < 0) {
      totalSpent += Math.abs(tx.amount);
    } else if (tx.amount > 0) {
      totalReceived += tx.amount;
    }
  }

  return {
    total_spent: totalSpent,
    total_received: totalReceived,
    net_flow: totalReceived - totalSpent,
    transaction_count: linkedTransactions.length
  };
}

function scoreCandidateTransaction(tx, keywords, person, openDebts) {
  const normalizedDesc = normalizeForMatch(tx.description);
  if (/comiss|imp\.?selo|imposto do selo/.test(normalizedDesc)) {
    return null;
  }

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
    type: payload.type !== undefined
      ? requireEnum(payload.type, PROFILE_TYPES, 'type')
      : existing?.type || 'PERSON',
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
    throw createHttpError(404, 'Perfil não encontrado.');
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
    throw createHttpError(404, 'Perfil não encontrado.');
  }

  const linked_transactions = transactionRepo.findByPersonId(id);
  const activity_summary = computeActivitySummary(linked_transactions);
  const debts = debtRepo.findAll({ personId: id });
  const settlements = settlementRepo.findByPerson(id);
  const suggested_transactions = person.type === 'ENTITY'
    ? []
    : getSuggestedTransactionsForPerson(id);

  return {
    ...person,
    linked_transactions,
    activity_summary,
    debts,
    settlements,
    suggested_transactions
  };
}

export function getLinkableTransactionsForPerson(personId, searchQuery) {
  const person = personRepo.findById(personId);
  if (!person) {
    throw createHttpError(404, 'Perfil não encontrado.');
  }

  const search = searchQuery !== undefined ? String(searchQuery).trim() : person.name;
  return transactionRepo.findLinkableTransactions({ search, limit: 100 });
}

export function linkTransactionsToPerson(personId, payload) {
  const person = personRepo.findById(personId);
  if (!person) {
    throw createHttpError(404, 'Perfil não encontrado.');
  }

  if (!Array.isArray(payload.transactionIds) || payload.transactionIds.length === 0) {
    throw createHttpError(400, 'Indica pelo menos um ID em "transactionIds".');
  }
  if (payload.transactionIds.length > 500) {
    throw createHttpError(400, 'O máximo permitido por associação em lote é de 500 movimentos.');
  }

  const uniqueIds = [...new Set(payload.transactionIds.map((id) => requirePositiveInteger(Number(id), 'transactionIds')))];
  return transactionRepo.assignPersonToTransactions(person.id, uniqueIds);
}

export function discoverProfiles() {
  const transactions = personRepo.findTransactionsForDiscovery();
  const existingSet = buildExistingProfileSet(personRepo.findAllForDedup());
  const candidateMap = new Map();

  for (const tx of transactions) {
    const extracted = extractCandidateFromDescription(tx.description);
    if (!extracted) continue;

    const key = normalizeForMatch(extracted.name);
    if (!key || existingSet.has(key)) continue;

    if (!candidateMap.has(key)) {
      candidateMap.set(key, {
        name: extracted.name,
        suggestedType: extracted.suggestedType,
        count: 0,
        totalAmount: 0,
        sampleDescription: tx.description
      });
    }

    const entry = candidateMap.get(key);
    entry.count += 1;
    entry.totalAmount += tx.amount;
  }

  const candidates = Array.from(candidateMap.values())
    .filter((c) => c.suggestedType === 'PERSON' || c.count >= 2)
    .sort((a, b) => b.count - a.count || Math.abs(b.totalAmount) - Math.abs(a.totalAmount));

  return { candidates };
}

export function bulkCreateProfiles(payload) {
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    throw createHttpError(400, 'Indica uma lista não vazia de perfis em "items".');
  }
  if (payload.items.length > 100) {
    throw createHttpError(400, 'O máximo permitido por lote é de 100 perfis.');
  }

  const validItems = payload.items.map((item) => ({
    name: requireNonEmptyString(item.name, 'name'),
    type: requireEnum(item.type || 'PERSON', PROFILE_TYPES, 'type')
  }));

  const existingSet = buildExistingProfileSet(personRepo.findAllForDedup());
  const db = getDatabase();

  const created = db.transaction(() => {
    const inserted = [];
    for (const item of validItems) {
      const normalized = normalizeForMatch(item.name);
      if (existingSet.has(normalized)) continue;

      existingSet.add(normalized);
      const profile = personRepo.create({
        name: item.name,
        type: item.type,
        match_keywords: item.name,
        notes: null
      });
      inserted.push(profile);
    }
    return inserted;
  })();

  return {
    createdCount: created.length,
    created
  };
}

export function createPerson(payload) {
  const validData = validatePersonPayload(payload);
  try {
    return personRepo.create(validData);
  } catch (error) {
    if (isSqliteUniqueError(error)) {
      throw createHttpError(409, 'Já existe um perfil com esse nome.');
    }
    throw error;
  }
}

export function updatePerson(id, payload) {
  const existing = personRepo.findById(id);
  if (!existing) {
    throw createHttpError(404, 'Perfil não encontrado.');
  }

  const validData = validatePersonPayload(payload, existing);
  try {
    return personRepo.update(id, validData);
  } catch (error) {
    if (isSqliteUniqueError(error)) {
      throw createHttpError(409, 'Já existe outro perfil com esse nome.');
    }
    throw error;
  }
}

export function deletePerson(id) {
  const existing = personRepo.findById(id);
  if (!existing) {
    throw createHttpError(404, 'Perfil não encontrado.');
  }
  personRepo.remove(id);
}