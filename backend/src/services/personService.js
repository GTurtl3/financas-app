// Imports
import { getDatabase } from '../db/database.js';
import * as personRepo from '../repositories/personRepository.js';
import * as debtRepo from '../repositories/debtRepository.js';
import * as settlementRepo from '../repositories/settlementRepository.js';
import * as transactionRepo from '../repositories/transactionRepository.js';
import {
  createHttpError,
  isPlainObject,
  isSqliteUniqueError,
  optionalId,
  optionalString,
  requireEnum,
  requireIdArray,
  requireNonEmptyString,
  requirePlainObject,
  requirePositiveInteger
} from '../utils/validation.js';

import { merchantKey, isChannelKey, isGenericKeyword } from '../utils/merchant.js';

export { deletePerson, undoDeletePerson } from './person/deletion.js';
export { previewProfileCleanup, applyProfileCleanup, undoProfileCleanup } from './person/cleanup.js';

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
    /^(?:trf\.?\s*mb\s*way\s+(?:para|de)|trf\.?\s*mbway\s+(?:para|de)|mb\s*way\s+(?:para|de)|trf\.?\s*imed\.?\s+(?:para|de)|transfer[eê]ncia\s+(?:para|de)|transfer\s+(?:to|from))\s+(.+)$/i
  );
  if (personMatch) {
    const cleanedName = personMatch[1]
      .replace(/-[a-z]?\d{5,}$/i, '')
      .replace(/[*,._]+/g, ' ')
      .replace(/\b\d{3,}\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleanedName || isOpaqueReference(cleanedName) || isGenericKeyword(cleanedName)) return null;
    return { name: toTitleCase(cleanedName), suggestedType: 'PERSON' };
  }

  if (/^(imp\.selo|comiss|juros)/i.test(raw) || isOpaqueReference(raw)) {
    return null;
  }

  // Mesma extração do motor: remove canais/prefixos genéricos
  // (COB REC, COMPRA ESTRANG/MBW/TPA, DÉBITO DIRETO-…), códigos
  // numéricos e fica o subcomerciante real (PAYPAL *NETFLIX → Netflix).
  // Canal sem subcomerciante e genéricos nunca viram perfil.
  const key = merchantKey(raw);
  if (!key || isChannelKey(key) || isGenericKeyword(key) || isOpaqueReference(key)) return null;
  return { name: toTitleCase(key), suggestedType: 'ENTITY' };
}

// Variantes do mesmo nome: um é prefixo do outro (truncado), aceitando
// última palavra como inicial ("Ana Maria S" ~ "Ana Maria Silva").
function isNameVariant(a, b) {
  const ta = normalizeForMatch(a).split(' ').filter(Boolean);
  const tb = normalizeForMatch(b).split(' ').filter(Boolean);
  if (!ta.length || !tb.length || ta[0] !== tb[0]) return false;
  const shared = Math.min(ta.length, tb.length);
  return ta.slice(0, shared).every((word, i) => word === tb[i]
    || (i === shared - 1 && ((word.length === 1 && tb[i].startsWith(word))
      || (tb[i].length === 1 && word.startsWith(tb[i])))));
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
  requirePlainObject(payload);
  return {
    name: payload.name !== undefined
      ? requireNonEmptyString(payload.name, 'name')
      : (existing ? existing.name : requireNonEmptyString(payload.name, 'name')),
    type: payload.type !== undefined
      ? requireEnum(payload.type, PROFILE_TYPES, 'type')
      : existing?.type || 'PERSON',
    match_keywords: payload.match_keywords !== undefined
      ? optionalString(payload.match_keywords, 'match_keywords', { maxLength: 1000 })
      : existing?.match_keywords ?? null,
    notes: payload.notes !== undefined
      ? optionalString(payload.notes, 'notes')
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

  const candidates = transactionRepo.findUnlinkedSettlementCandidates(300, 0, personId);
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

export function getLinkableTransactionsForPerson(personId, searchQuery, { limit = 100, offset = 0 } = {}) {
  const person = personRepo.findById(personId);
  if (!person) {
    throw createHttpError(404, 'Perfil não encontrado.');
  }

  if (searchQuery !== undefined && typeof searchQuery !== 'string') {
    throw createHttpError(400, 'O campo "search" deve ser texto.');
  }
  const search = searchQuery !== undefined ? searchQuery.trim().slice(0, 200) : person.name;
  const limitRaw = Number(limit); const offsetRaw = Number(offset);
  if (!Number.isSafeInteger(limitRaw) || limitRaw < 1 || limitRaw > 500
    || !Number.isSafeInteger(offsetRaw) || offsetRaw < 0 || offsetRaw > 1000000) {
    throw createHttpError(400, 'Paginação inválida (limit 1-500, offset 0-1000000).');
  }
  const pageSize = limitRaw;
  const pageOffset = offsetRaw;
  const items = transactionRepo.findLinkableTransactions({ search, limit: pageSize + 1, offset: pageOffset });
  return { items: items.slice(0, pageSize), has_more: items.length > pageSize, limit: pageSize, offset: pageOffset };
}

export function linkTransactionsToPerson(personId, payload) {
  requirePlainObject(payload);
  const person = personRepo.findById(personId);
  if (!person) {
    throw createHttpError(404, 'Perfil não encontrado.');
  }

  if (!Array.isArray(payload.transactionIds) || payload.transactionIds.length === 0) {
    throw createHttpError(400, 'Indica pelo menos um ID em "transactionIds".');
  }
  if (payload.transactionIds.length > 10000) {
    throw createHttpError(400, 'O máximo permitido por associação em lote é de 10000 movimentos.');
  }

  const uniqueIds = [...new Set(requireIdArray(payload.transactionIds, 'transactionIds'))];
  return transactionRepo.assignPersonToTransactions(person.id, uniqueIds);
}

export function discoverProfiles() {
  const transactions = personRepo.findTransactionsForDiscovery();
  const existingPeople = personRepo.findAllForDedup();
  const existingSet = buildExistingProfileSet(existingPeople);
  const candidateMap = new Map();

  for (const tx of transactions) {
    const extracted = extractCandidateFromDescription(tx.description);
    if (!extracted) continue;

    const key = normalizeForMatch(extracted.name);
    if (!key || existingSet.has(key)) continue;
    // Self/variante truncada de perfil existente não é perfil novo
    // (exige 2+ palavras no nome mais curto para não fundir homónimos).
    if (existingPeople.some((p) => Math.min(p.name.split(' ').length, extracted.name.split(' ').length) >= 2
      && isNameVariant(p.name, extracted.name))) continue;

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

  // Fundir variantes (truncado/completo) no nome mais longo, somando
  // contagens — uma decisão por pessoa/entidade, não por grafia.
  const merged = [];
  for (const candidate of candidateMap.values()) {
    const twin = merged.find((c) => c.suggestedType === candidate.suggestedType
      && Math.min(c.name.split(' ').length, candidate.name.split(' ').length) >= 2
      && isNameVariant(c.name, candidate.name));
    if (!twin) { merged.push(candidate); continue; }
    twin.count += candidate.count;
    twin.totalAmount += candidate.totalAmount;
    if (candidate.name.length > twin.name.length) twin.name = candidate.name;
  }

  const candidates = merged
    .filter((c) => c.suggestedType === 'PERSON' || c.count >= 2)
    .sort((a, b) => b.count - a.count || Math.abs(b.totalAmount) - Math.abs(a.totalAmount));

  return { candidates };
}

export function bulkCreateProfiles(payload) {
  requirePlainObject(payload);
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    throw createHttpError(400, 'Indica uma lista não vazia de perfis em "items".');
  }
  if (payload.items.length > 10000) {
    throw createHttpError(400, 'O máximo permitido por lote é de 10000 perfis.');
  }

  if (payload.items.some((item) => !isPlainObject(item))) {
    throw createHttpError(400, 'Cada perfil em "items" deve ser um objeto.');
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

  let batchId = null;
  if (created.length) {
    const audit = db.prepare("INSERT INTO audit_log (action, entity, details) VALUES ('PEOPLE_BULK', 'person', ?)")
      .run(JSON.stringify({ created_ids: created.map((profile) => profile.id) }));
    batchId = Number(audit.lastInsertRowid);
  }
  return {
    createdCount: created.length,
    skippedCount: validItems.length - created.length,
    created,
    batch_id: batchId
  };
}

export function undoBulkCreateProfiles(batchId) {
  const db = getDatabase();
  const entry = db.prepare('SELECT * FROM audit_log WHERE id = ?').get(Number(batchId));
  if (!entry || entry.action !== 'PEOPLE_BULK' || entry.undone_at) {
    throw createHttpError(400, 'Esta ação não pode ser desfeita.');
  }
  const { created_ids: createdIds = [] } = JSON.parse(entry.details || '{}');
  return db.transaction(() => {
    let undone = 0;
    let kept = 0;
    for (const id of createdIds) {
      const refs = db.prepare(`
        SELECT
          (SELECT COUNT(*) FROM debts WHERE person_id = ?) +
          (SELECT COUNT(*) FROM debt_settlements WHERE person_id = ?) +
          (SELECT COUNT(*) FROM recurring_payments WHERE person_id = ?) +
          (SELECT COUNT(*) FROM bills WHERE person_id = ?) +
          (SELECT COUNT(*) FROM transactions WHERE person_id = ?) +
          (SELECT COUNT(*) FROM categorization_rules WHERE person_id = ?) AS total
      `).get(id, id, id, id, id, id).total;
      if (refs > 0) { kept += 1; continue; }
      undone += db.prepare('DELETE FROM people WHERE id = ?').run(id).changes;
    }
    db.prepare("UPDATE audit_log SET undone_at = datetime('now') WHERE id = ?").run(entry.id);
    return { undone, kept, batch_id: entry.id };
  })();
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
