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
// Léxico PT desacoplado dos nomes da BD: devolve chaves semânticas,
// resolvidas em runtime para o category_id existente (mapa de nomes
// conhecidos, por ordem de preferência). Sem correspondência inequívoca
// devolve null (exceções) — nunca cria categorias nem renomeia existentes.
// Confiança: monopropósito teto 92, multipropósito teto 75 (só sugere).
const SEMANTIC_CATEGORY_NAMES = {
  GROCERIES: ['Supermercado', 'Supermercados'],
  RESTAURANTS: ['Restaurantes e Cafés', 'Restauração', 'Restaurantes'],
  HOUSING: ['Casa e Serviços', 'Casa & Serviços', 'Casa', 'Serviços'],
  TELECOM: ['Telecomunicações e Subscrições', 'Telecomunicações', 'Lazer & Subscrições', 'Subscrições', 'Casa & Serviços', 'Casa e Serviços'],
  TRANSPORT: ['Transportes', 'Transporte'],
  HEALTH: ['Saúde'],
  SHOPPING: ['Compras e Vestuário', 'Compras', 'Shopping'],
  LEISURE_TRAVEL: ['Lazer e Viagens', 'Lazer & Subscrições', 'Lazer', 'Viagens', 'Viagem'],
  EDUCATION: ['Educação'],
  BANK_FEES: ['Impostos e Taxas Bancárias', 'Taxas & Comissões', 'Comissões', 'Taxas'],
  CASH_ATM: ['Levantamentos e Dinheiro', 'Levantamentos', 'Levantamento', 'Dinheiro', 'ATM'],
  SALARY: ['Salário e Trabalho', 'Salário'],
  OTHER_INCOME: ['Outros Rendimentos', 'Rendimentos Extra'],
  OTHER: ['Outros / Por Rever', 'Outros (Despesa)', 'Outros (Receita)', 'Outros']
};

const PT_LEXICON = [
  { semanticKey: 'GROCERIES', mono: ['CONTINENTE', 'CONTIN BOM DIA', 'PINGO DOCE', 'LIDL', 'MERCADONA', 'AUCHAN', 'MINI PRECO', 'MINIPRECO', 'ALDI', 'SPAR', 'INTERMARCHE'] },
  { semanticKey: 'RESTAURANTS', mono: ['UBER EATS', 'GLOVO', 'BOLT FOOD', 'MCDONALDS', 'BURGER KING', 'PADARIA', 'PAO QUENTE', 'CONFEITARIA', 'RESTAURANTE', 'CHURRASQ', 'HAMBURGUERIA'], multi: ['CAFE'] },
  { semanticKey: 'TELECOM', mono: ['MEO', 'NOS', 'VODAFONE', 'ALTICE', 'SPOTIFY', 'NETFLIX', 'YOUTUBE'], multi: ['APPLE', 'GOOGLE', 'MICROSOFT', 'LOVABLE', 'RESUME IO'] },
  { semanticKey: 'LEISURE_TRAVEL', mono: ['NOS CINEMAS', 'CINEMAS', 'RYANAIR', 'TAP', 'EASYJET', 'BOOKING', 'AIRBNB'] },
  { semanticKey: 'TRANSPORT', mono: ['GALP', 'BP', 'REPSOL', 'PRIO', 'VIA VERDE', 'CP', 'METRO', 'TMP', 'ANDANTE'], multi: ['UBER', 'BOLT'] },
  { semanticKey: 'HOUSING', mono: ['EDP', 'AGUAS', 'CREDITO HABITACAO', 'CONDOMINIO', 'IMI'], multi: ['SEGURO', 'AEGON', 'CREDITO CONSUMO', 'CREDITO PESSOAL', 'BICREDIT', 'SEGURANCA SOCIAL', 'PAGAMENTO AO ESTADO'] },
  { semanticKey: 'HEALTH', mono: ['FARMACIA', 'WELLS', 'CLINICA', 'HOSPITAL', 'VETERINARIO'] },
  { semanticKey: 'SHOPPING', mono: ['DECATHLON', 'TEMU', 'BRICOLAGE', 'FNAC', 'LIVRARIA'], multi: ['WORTEN', 'AMAZON', 'EL CORTE INGLES', 'IKEA'] },
  { semanticKey: 'BANK_FEES', mono: ['COMISSAO', 'IMPOSTO DO SELO', 'IMPOSTO DE SELO', 'IMP SELO', 'IMPOSTO SELO', 'JUROS ULTRAP', 'JUROS', 'MANUTENCAO DE CONTA'] }
];

// Helper Methods
function normalizeText(text) {
  return String(text || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' E ')
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Resolve chave semântica -> category_id existente. Fail-closed: nome
// ambíguo (2+ categorias distintas com o mesmo nome normalizado) ou sem
// correspondência devolve null; nunca cria categoria.
const resolverCache = new WeakMap();
export function resolveSemanticCategoryId(semanticKey, categories) {
  const names = SEMANTIC_CATEGORY_NAMES[semanticKey];
  if (!names || !Array.isArray(categories)) return null;
  let byName = resolverCache.get(categories);
  if (!byName) {
    byName = new Map();
    for (const c of categories) {
      const key = normalizeText(c.name);
      byName.set(key, byName.has(key) ? null : c.id);
    }
    resolverCache.set(categories, byName);
  }
  for (const name of names) {
    const found = byName.get(normalizeText(name));
    if (found) return found;
    if (found === null) return null;
  }
  return null;
}

// Keywords pré-normalizadas uma vez (performance a 60k movimentos).
for (const spec of PT_LEXICON) {
  spec.mono = (spec.mono || []).map(normalizeText);
  spec.multi = (spec.multi || []).map(normalizeText);
}
function keywordMatches(paddedText, keyword) {
  return paddedText.includes(` ${keyword} `);
}

// Devolve { semanticKey, confidence } ou null. Match por fronteira de
// palavra: 'NOS'/'BP'/'CP' nunca casam dentro de outra palavra.
export function matchPortugueseEntitySpec(description) {
  const text = normalizeText(description);
  // BK + número de loja nos extratos PT é Burger King (ex.: BK17333).
  if (/\bBK\d{3,}\b/.test(text)) return { semanticKey: 'RESTAURANTS', confidence: 92 };
  const padded = ` ${text} `;
  let multi = null;
  for (const spec of PT_LEXICON) {
    if ((spec.mono || []).some((kw) => keywordMatches(padded, kw))) {
      return { semanticKey: spec.semanticKey, confidence: 92 };
    }
    if (!multi && (spec.multi || []).some((kw) => keywordMatches(padded, kw))) {
      multi = { semanticKey: spec.semanticKey, confidence: 75 };
    }
  }
  return multi;
}

function autoCategorizeCommonEntities() {
  const uncategorized = transactionRepo.findUncategorized();
  if (uncategorized.length === 0) return 0;

  const categories = categoryRepo.findAll();
  const db = getDatabase();

  return db.transaction(() => {
    let updatedCount = 0;
    for (const tx of uncategorized) {
      if (tx.type !== 'EXPENSE' || tx.amount >= 0) continue; // positivo = reembolso/anulação

      const spec = matchPortugueseEntitySpec(tx.description);
      // Multipropósito (75) só sugere; nunca aplica direto.
      if (!spec || spec.confidence < 92) continue;

      const categoryId = resolveSemanticCategoryId(spec.semanticKey, categories);
      if (!categoryId) continue;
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
  const updateStmt = db.prepare(`UPDATE transactions SET person_id = ?, updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ? AND is_locked = 0`);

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
