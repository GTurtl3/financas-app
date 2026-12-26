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

// Apagar perfil NÃO cascata dívidas em silêncio: com dívidas/acertos é
// preciso confirmação explícita (409 com contagens sem ela) e mesmo assim
// fica snapshot em auditoria para desfazer (pessoa + dívidas + acertos +
// ligações que o SET NULL apagaria).
const PERSON_LINK_TABLES = ['transactions', 'categorization_rules', 'recurring_payments', 'bills'];

export function deletePerson(id, { confirm = false } = {}) {
  const existing = personRepo.findById(id);
  if (!existing) {
    throw createHttpError(404, 'Perfil não encontrado.');
  }
  const db = getDatabase();
  const debts = db.prepare('SELECT * FROM debts WHERE person_id = ? ORDER BY id').all(id);
  const settlements = db.prepare('SELECT * FROM debt_settlements WHERE person_id = ? ORDER BY id').all(id);
  if ((debts.length || settlements.length) && !confirm) {
    const error = createHttpError(409,
      `Este perfil tem ${debts.length} dívida(s) e ${settlements.length} acerto(s). `
      + 'Apagar remove-os também. Confirma para continuar (podes desfazer depois).');
    error.code = 'PERSON_HAS_DEBTS';
    error.details = { debts: debts.length, settlements: settlements.length };
    throw error;
  }
  return db.transaction(() => {
    const links = {};
    for (const table of PERSON_LINK_TABLES) {
      links[table] = db.prepare(`SELECT id FROM ${table} WHERE person_id = ?`).all(id).map((r) => r.id);
    }
    const audit = db.prepare(
      "INSERT INTO audit_log (action, entity, entity_id, details) VALUES ('PERSON_DELETE', 'person', ?, ?)"
    ).run(id, JSON.stringify({ person: existing, debts, settlements, links }));
    personRepo.remove(id);
    return {
      deleted: true,
      batch_id: Number(audit.lastInsertRowid),
      undoable: true,
      deleted_debts: debts.length,
      deleted_settlements: settlements.length
    };
  })();
}

export function undoDeletePerson(batchId) {
  const db = getDatabase();
  const entry = db.prepare('SELECT * FROM audit_log WHERE id = ?').get(Number(batchId));
  if (!entry || entry.action !== 'PERSON_DELETE' || entry.undone_at) {
    throw createHttpError(400, 'Esta ação não pode ser desfeita.');
  }
  const { person, debts = [], settlements = [], links = {} } = JSON.parse(entry.details || '{}');
  return db.transaction(() => {
    if (!db.prepare('SELECT id FROM people WHERE id = ?').get(person.id)) {
      db.prepare(`INSERT INTO people (id, name, type, match_keywords, notes, created_at)
        VALUES (?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`)
        .run(person.id, person.name, person.type, person.match_keywords, person.notes, person.created_at || null);
    }
    for (const debt of debts) {
      if (db.prepare('SELECT id FROM debts WHERE id = ?').get(debt.id)) continue;
      const txId = debt.transaction_id
        && db.prepare('SELECT id FROM transactions WHERE id = ?').get(debt.transaction_id)
        ? debt.transaction_id : null;
      db.prepare(`INSERT INTO debts (id, person_id, transaction_id, direction, amount, description, date, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`)
        .run(debt.id, person.id, txId, debt.direction, debt.amount, debt.description,
          debt.date, debt.status, debt.created_at || null);
    }
    for (const settlement of settlements) {
      if (db.prepare('SELECT id FROM debt_settlements WHERE id = ?').get(settlement.id)) continue;
      const debtId = settlement.debt_id
        && db.prepare('SELECT id FROM debts WHERE id = ?').get(settlement.debt_id)
        ? settlement.debt_id : null;
      const txId = settlement.transaction_id
        && db.prepare('SELECT id FROM transactions WHERE id = ?').get(settlement.transaction_id)
        ? settlement.transaction_id : null;
      db.prepare(`INSERT INTO debt_settlements
        (id, person_id, debt_id, transaction_id, direction, payment_method, amount, date, notes,
         original_transaction_type, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`)
        .run(settlement.id, person.id, debtId, txId, settlement.direction,
          settlement.payment_method, settlement.amount, settlement.date,
          settlement.notes, settlement.original_transaction_type ?? null,
          settlement.created_at || null);
    }
    for (const table of PERSON_LINK_TABLES) {
      const stmt = db.prepare(`UPDATE ${table} SET person_id = ? WHERE id = ? AND person_id IS NULL`);
      for (const rowId of links[table] || []) stmt.run(person.id, rowId);
    }
    db.prepare("UPDATE audit_log SET undone_at = datetime('now') WHERE id = ?").run(entry.id);
    return { undone: true, batch_id: entry.id, person_id: person.id };
  })();
}