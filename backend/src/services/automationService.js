// Imports
import { getDatabase } from '../db/database.js';
import * as categoryRepo from '../repositories/categoryRepository.js';
import * as transactionRepo from '../repositories/transactionRepository.js';
import * as personRepo from '../repositories/personRepository.js';
import * as ruleService from './ruleService.js';
import * as tagRepo from '../repositories/tagRepository.js';
import * as personService from './personService.js';
import * as transactionService from './transactionService.js';

// Variables
const PT_ENTITY_SPECS = [
  {
    preferredName: 'Supermercado',
    aliases: ['Supermercados'],
    type: 'EXPENSE',
    color: '#10B981',
    icon: 'shopping-cart',
    keywords: ['CONTINENTE', 'CONTIN BOM DIA', 'PINGO DOCE', 'LIDL', 'MERCADONA', 'AUCHAN', 'MINI PRECO', 'MINIPRECO', 'ALDI', 'SPAR', 'INTERMARCHE']
  },
  {
    preferredName: 'Restauração',
    aliases: ['Restaurantes', 'Restauracao'],
    type: 'EXPENSE',
    color: '#F59E0B',
    icon: 'utensils',
    keywords: ['UBER EATS', 'GLOVO', 'BOLT FOOD', 'MCDONALDS', 'BURGER KING', 'BK3', 'PADARIA', 'PAO QUENTE', 'CONFEITARIA', 'CAFE', 'RESTAURANTE', 'REST ', 'CHURRASQ', 'HAMBURGUERIA']
  },
  {
    preferredName: 'Lazer & Subscrições',
    aliases: ['Subscrições', 'Subscricoes', 'Lazer'],
    type: 'EXPENSE',
    color: '#EC4899',
    icon: 'film',
    keywords: ['NOS CINEMAS', 'CINEMAS', 'SPOTIFY', 'NETFLIX', 'YOUTUBE', 'APPLE', 'GOOGLE', 'MICROSOFT', 'LOVABLE', 'RESUME.IO']
  },
  {
    preferredName: 'Transportes',
    aliases: ['Transporte'],
    type: 'EXPENSE',
    color: '#3B82F6',
    icon: 'car',
    keywords: ['GALP', 'BP', 'REPSOL', 'PRIO', 'VIA VERDE', 'UBER', 'BOLT', 'CP ', 'METRO', 'TMP', 'TIP', 'REDE NACIONAL', 'RNE ']
  },
  {
    preferredName: 'Casa & Serviços',
    aliases: ['Serviços', 'Servicos', 'Casa'],
    type: 'EXPENSE',
    color: '#8B5CF6',
    icon: 'home',
    keywords: ['MEO', 'NOS', 'VODAFONE', 'ALTICE', 'EDP', 'AGUAS', 'SEGURO', 'AEGON', 'CREDITO HABITACAO', 'CREDITO CONSUMO', 'CREDITO PESSOAL', 'BICREDIT', 'INST GEST FINANC', 'SEGURANCA SOCIAL', 'PAGAMENTO AO ESTADO']
  },
  {
    preferredName: 'Saúde',
    aliases: ['Saude'],
    type: 'EXPENSE',
    color: '#EF4444',
    icon: 'heart-pulse',
    keywords: ['FARMACIA', 'WELL S', 'WELLS', 'CLINICA', 'HOSPITAL', 'VETERINARIO']
  },
  {
    preferredName: 'Compras',
    aliases: ['Shopping'],
    type: 'EXPENSE',
    color: '#06B6D4',
    icon: 'shopping-bag',
    keywords: ['WORTEN', 'DECATHLON', 'TEMU', 'AMAZON', 'EL CORTE INGLES', 'BRICOLAGE', 'FNAC', 'IKEA', 'LIVRARIA']
  },
  {
    preferredName: 'Viagens',
    aliases: ['Viagem'],
    type: 'EXPENSE',
    color: '#14B8A6',
    icon: 'plane',
    keywords: ['RYANAIR', 'TAP ', 'EASYJET', 'BOOKING', 'AIRBNB']
  },
  {
    preferredName: 'Taxas & Comissões',
    aliases: ['Comissões', 'Taxas'],
    type: 'EXPENSE',
    color: '#64748B',
    icon: 'percent',
    keywords: ['COMISSAO', 'COMISS', 'IMP.SELO', 'IMPOSTO DO SELO', 'JUROS ULTRAP']
  }
];

// Helper Methods
function normalizeText(text) {
  return String(text || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\x00-\x1F\x7F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildCategoryLookup(categories) {
  const map = new Map();
  for (const cat of categories) {
    map.set(normalizeText(cat.name), cat);
  }
  return map;
}

function resolveOrCreateCategoryId(spec, categoryLookup) {
  const candidates = [spec.preferredName, ...spec.aliases];
  for (const name of candidates) {
    const found = categoryLookup.get(normalizeText(name));
    if (found) return found.id;
  }

  const created = categoryRepo.getOrCreate({
    name: spec.preferredName,
    type: spec.type,
    color: spec.color,
    icon: spec.icon
  });
  categoryLookup.set(normalizeText(created.name), created);
  return created.id;
}

export function matchPortugueseEntitySpec(normalizedDescription) {
  // BK + número de loja nos extratos PT é Burger King (ex.: BK17333, BK3190).
  if (/\bBK\d{3,}\b/.test(normalizedDescription)) {
    return PT_ENTITY_SPECS.find((spec) => spec.preferredName === 'Restauração');
  }
  for (const spec of PT_ENTITY_SPECS) {
    if (spec.keywords.some((kw) => normalizedDescription.includes(kw))) {
      return spec;
    }
  }
  return null;
}

function autoCategorizeCommonEntities() {
  const uncategorized = transactionRepo.findUncategorized();
  if (uncategorized.length === 0) return 0;

  const categoryLookup = buildCategoryLookup(categoryRepo.findAll());
  const db = getDatabase();

  return db.transaction(() => {
    let updatedCount = 0;
    for (const tx of uncategorized) {
      if (tx.type !== 'EXPENSE' || tx.amount >= 0) continue; // positivo = reembolso/anulação

      const normalizedDesc = normalizeText(tx.description);
      const spec = matchPortugueseEntitySpec(normalizedDesc);
      if (!spec) continue;

      const categoryId = resolveOrCreateCategoryId(spec, categoryLookup);
      transactionRepo.updateCategoryAndType(tx.id, categoryId, tx.type);
      updatedCount += 1;
    }
    return updatedCount;
  })();
}

function autoCreateDetectedPeople() {
  const { candidates } = personService.discoverProfiles();
  const personItems = candidates
    .filter((c) => c.suggestedType === 'PERSON')
    .map((c) => ({ name: c.name, type: 'PERSON' }));

  if (personItems.length === 0) return 0;
  const res = personService.bulkCreateProfiles({ items: personItems });
  return res.createdCount;
}

function isBankFeeOrTaxDescription(normalizedDesc) {
  return (
    normalizedDesc.includes('COMISS') ||
    normalizedDesc.includes('IMP.SELO') ||
    normalizedDesc.includes('IMPOSTO DO SELO')
  );
}

function buildProfileKeywordMatchers(peopleList) {
  const matchers = [];
  for (const person of peopleList) {
    const rawKeywords = person.match_keywords && person.match_keywords.trim().length > 0
      ? person.match_keywords
      : person.name;

    const keywords = rawKeywords
      .split(',')
      .map(normalizeText)
      .filter((kw) => kw.length >= 2);

    for (const kw of keywords) {
      matchers.push({ personId: person.id, keyword: kw, length: kw.length });
    }
  }

  return matchers.sort((a, b) => b.length - a.length);
}

function autoLinkTransactionsToProfiles() {
  const unlinkedTxs = transactionRepo.findTransactionsWithoutPerson();
  if (unlinkedTxs.length === 0) return 0;

  const matchers = buildProfileKeywordMatchers(personRepo.findAllForDedup());
  if (matchers.length === 0) return 0;

  const db = getDatabase();
  const updateStmt = db.prepare('UPDATE transactions SET person_id = ? WHERE id = ?');

  return db.transaction(() => {
    let linkedCount = 0;
    for (const tx of unlinkedTxs) {
      const normalizedDesc = normalizeText(tx.description);
      if (isBankFeeOrTaxDescription(normalizedDesc)) continue;

      const matched = matchers.find((m) => normalizedDesc.includes(m.keyword));
      if (matched) {
        updateStmt.run(matched.personId, tx.id);
        linkedCount += 1;
      }
    }
    return linkedCount;
  })();
}

function autoTagMbWayMovements() {
  const mbwayTag = tagRepo.findByNameCaseInsensitive('MBWAY');
  if (!mbwayTag) return 0;

  const db = getDatabase();
  const mbwayRows = db.prepare(`
    SELECT id FROM transactions
    WHERE LOWER(description) LIKE '%mb way%' OR LOWER(description) LIKE '%mbway%'
  `).all();

  if (mbwayRows.length === 0) return 0;
  return tagRepo.addTagsToTransactionsBulk(mbwayRows.map((r) => r.id), [mbwayTag.id]);
}

// Main Logic
// Só regras explícitas do utilizador são aplicadas sem confirmação.
// Heurísticas (entidades, pessoas, tags, transferências) vivem em
// organizationService como sugestões com confiança para rever.
export function autoOrganize() {
  const rulesSummary = ruleService.applyRulesToUncategorized();
  return {
    rulesApplied: rulesSummary.updated,
    tagsAdded: rulesSummary.tagsAdded || 0,
    autoCategorized: 0,
    profilesCreated: 0,
    transactionsLinkedToProfiles: 0,
    transfersLinked: 0
  };
}
