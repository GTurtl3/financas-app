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
  GROCERIES: ['Alimentação e Supermercado', 'Supermercado', 'Supermercados'],
  RESTAURANTS: ['Restaurantes e Cafés', 'Restauração', 'Restaurantes'],
  HOUSING: ['Casa e Serviços', 'Casa & Serviços', 'Casa', 'Serviços'],
  TELECOM: ['Telecomunicações e Subscrições', 'Telecomunicações', 'Lazer & Subscrições', 'Subscrições', 'Casa & Serviços', 'Casa e Serviços'],
  TRANSPORT: ['Transportes', 'Transporte'],
  HEALTH: ['Saúde'],
  SHOPPING: ['Compras e Vestuário', 'Compras', 'Shopping'],
  LEISURE_TRAVEL: ['Lazer e Viagens', 'Lazer & Subscrições', 'Lazer', 'Viagens', 'Viagem'],
  EDUCATION: ['Educação e Formação', 'Educação'],
  TRAVEL: ['Viagens', 'Lazer e Viagens'],
  PETS: ['Animais'],
  WORK_BUSINESS: ['Trabalho e Negócio', 'Salário e Trabalho'],
  TAXES: ['Impostos', 'Impostos e Taxas', 'Impostos e Taxas Bancárias'],
  BANK_FEES: ['Impostos e Taxas Bancárias', 'Taxas & Comissões', 'Comissões', 'Taxas'],
  CASH_ATM: ['Levantamentos e Dinheiro', 'Levantamentos', 'Levantamento', 'Dinheiro', 'ATM'],
  SALARY: ['Salário e Trabalho', 'Salário'],
  PEOPLE_TRANSFERS: ['Transferências entre Pessoas'],
  REFUNDS_SHARES: ['Reembolsos e Partilhas'],
  SAVINGS_INVESTMENT: ['Poupança e Investimento'],
  CREDIT_DEBT: ['Crédito e Dívidas'],
  OTHER_INCOME: ['Outros Rendimentos', 'Rendimentos Extra'],
  OTHER: ['Outros / Por Rever', 'Outros (Despesa)', 'Outros (Receita)', 'Outros']
};

const PT_LEXICON = [
  { semanticKey: 'GROCERIES', mono: ['CONTINENTE', 'CONTIN BOM DIA', 'PINGO DOCE', 'LIDL', 'MERCADONA', 'AUCHAN', 'MINI PRECO', 'MINIPRECO', 'ALDI', 'SPAR', 'INTERMARCHE', 'LECLERC', 'FROIZ', 'COVIRAN', 'MEU SUPER', 'AMANHECER', 'MAKRO', 'RECHEIO', 'TALHO', 'PEIXARIA', 'FRUTARIA', 'SUPERMERCADO', 'SUPERMERC', 'MINIMERCADO', 'MERCEARIA', 'PANIFICADORA', 'PADARIA'] },
  { semanticKey: 'RESTAURANTS', mono: ['UBER EATS', 'GLOVO', 'BOLT FOOD', 'MCDONALDS', 'BURGER KING', 'KFC', 'PIZZA HUT', 'TELEPIZZA', 'DOMINOS', 'SUBWAY', 'STARBUCKS', 'PAO QUENTE', 'CONFEITARIA', 'PASTELARIA', 'RESTAURANTE', 'CHURRASQUEIRA', 'HAMBURGUERIA', 'CERVEJARIA', 'MARISQUEIRA', 'GELATARIA', 'SNACK BAR'], multi: ['CAFE', 'TASCA'] },
  { semanticKey: 'TELECOM', mono: ['MEO', 'NOS', 'VODAFONE', 'ALTICE', 'DIGI', 'NOWO', 'SPOTIFY', 'NETFLIX', 'YOUTUBE', 'DISNEY', 'ICLOUD', 'DROPBOX', 'ADOBE', 'CANVA', 'CHATGPT', 'OPENAI', 'GITHUB'], multi: ['APPLE', 'GOOGLE', 'MICROSOFT', 'LOVABLE', 'RESUME IO'] },
  { semanticKey: 'LEISURE_TRAVEL', mono: ['NOS CINEMAS', 'CINEMAS', 'CINEMA CITY', 'UCI', 'STEAM', 'PLAYSTATION', 'XBOX', 'NINTENDO'] },
  { semanticKey: 'TRAVEL', mono: ['RYANAIR', 'EASYJET', 'BOOKING', 'AIRBNB', 'HOTEL', 'HOSTEL', 'AGENCIA VIAGENS', 'COMPANHIA AEREA', 'TAP AIR', 'TAP PORTUGAL'] },
  { semanticKey: 'PETS', mono: ['VETERINARIO', 'CLINICA VETERINARIA', 'PET SHOP', 'PETSHOP', 'ZOOPLUS', 'ANIMALIA'] },
  { semanticKey: 'WORK_BUSINESS', mono: ['COWORK', 'CONTABILIDADE', 'HONORARIOS', 'RECIBOS VERDES'] },
  { semanticKey: 'TRANSPORT', mono: ['GALP', 'BP', 'REPSOL', 'PRIO', 'CEPSA', 'VIA VERDE', 'CP', 'METRO', 'TMP', 'ANDANTE', 'CARRIS', 'STCP', 'FLIXBUS', 'REDE EXPRESSOS', 'TRANSTEJO', 'ESTACIONAMENTO', 'EMEL', 'BRISA', 'PORTAGENS', 'UBER', 'BOLT', 'FERTAGUS', 'NAVEGANTE'], multi: ['OFICINA'] },
  { semanticKey: 'HOUSING', mono: ['EDP', 'IBERDROLA', 'ENDESA', 'GOLDENERGY', 'AGUAS', 'EPAL', 'CREDITO HABITACAO', 'CONDOMINIO', 'IMI', 'ARRENDAMENTO', 'RENDA CASA', 'RENDA HABITACAO'], multi: ['SEGURO', 'AEGON', 'SEGURANCA SOCIAL', 'PAGAMENTO AO ESTADO', 'RENDA'] },
  { semanticKey: 'CREDIT_DEBT', mono: ['CREDITO PESSOAL', 'CREDITO CONSUMO', 'BICREDIT', 'PRESTACAO CREDITO'], multi: ['PRESTACAO', 'EMPRESTIMO'] },
  { semanticKey: 'SAVINGS_INVESTMENT', mono: ['POUPANCA', 'INVESTIMENTO', 'DEPOSITO A PRAZO', 'PPR', 'ETF'], multi: ['REVOLUT INVEST'] },
  { semanticKey: 'REFUNDS_SHARES', mono: ['REEMBOLSO', 'PARTILHA DESPESAS'], multi: [] },
  { semanticKey: 'HEALTH', mono: ['FARMACIA', 'PARAFARMACIA', 'WELLS', 'CLINICA', 'HOSPITAL', 'DENTISTA', 'OTICA', 'GINASIO', 'BASIC FIT', 'SOLINCA', 'FITNESS'] },
  { semanticKey: 'SHOPPING', mono: ['DECATHLON', 'TEMU', 'BRICOLAGE', 'FNAC', 'LIVRARIA', 'PAPELARIA', 'ZARA', 'BERSHKA', 'STRADIVARIUS', 'PRIMARK', 'LEFTIES', 'SPORT ZONE', 'NIKE', 'ADIDAS', 'PCDIGA', 'RADIO POPULAR', 'MEDIAMARKT', 'LEGO', 'WORTEN', 'IKEA', 'MANGO', 'PULL BEAR'], multi: ['AMAZON', 'EL CORTE INGLES'] },
  { semanticKey: 'EDUCATION', mono: ['UDEMY', 'COURSERA', 'UNIVERSIDADE', 'FORMACAO', 'ISLA', 'INSTITUTO SUPERIOR', 'POLITECNICO', 'FACULDADE', 'CRECHE', 'EXPLICACOES', 'PROPINAS'], multi: ['ESCOLA', 'COLEGIO'] },
  { semanticKey: 'TAXES', mono: ['AUTORIDADE TRIBUTARIA', 'AT AUTORIDADE', 'SERVICO DE FINANCAS', 'DIRECAO GERAL DOS IMPOSTOS', 'IRS', 'IUC'] },
  { semanticKey: 'BANK_FEES', mono: ['COMISSAO', 'ANUIDADE', 'IMPOSTO DO SELO', 'IMPOSTO DE SELO', 'IMP SELO', 'IMPOSTO SELO', 'JUROS ULTRAP', 'JUROS', 'MANUTENCAO DE CONTA'] }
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

// Keywords pré-normalizadas uma vez e indexadas pelo primeiro token
// (performance a 60k movimentos): o match é por fronteira de palavra
// (' KW '), logo só keywords cujo primeiro token aparece como token
// inteiro na descrição podem casar — em vez de ~250 includes por
// movimento, verificam-se só os candidatos dos tokens presentes.
// `order` preserva o desempate original (primeiro do lexicon vence
// entre keywords do mesmo comprimento).
const LEXICON_BY_FIRST_TOKEN = new Map();
for (const spec of PT_LEXICON) {
  spec.mono = (spec.mono || []).map(normalizeText);
  spec.multi = (spec.multi || []).map(normalizeText);
}
{
  let monoOrder = 0;
  let multiOrder = 0;
  const indexKeyword = (semanticKey, kw, mono) => {
    if (!kw) return;
    const firstToken = kw.split(' ')[0];
    if (!LEXICON_BY_FIRST_TOKEN.has(firstToken)) LEXICON_BY_FIRST_TOKEN.set(firstToken, []);
    LEXICON_BY_FIRST_TOKEN.get(firstToken).push({
      semanticKey, kw, mono, order: mono ? monoOrder++ : multiOrder++
    });
  };
  for (const spec of PT_LEXICON) {
    for (const kw of spec.mono) indexKeyword(spec.semanticKey, kw, true);
    for (const kw of spec.multi) indexKeyword(spec.semanticKey, kw, false);
  }
}

// Devolve { semanticKey, confidence } ou null. Match por fronteira de
// palavra: 'NOS'/'BP'/'CP' nunca casam dentro de outra palavra.
export function matchPortugueseEntitySpec(description) {
  const text = normalizeText(description);
  // BK + número de loja nos extratos PT é Burger King (ex.: BK17333).
  if (/\bBK\d{3,}\b/.test(text)) return { semanticKey: 'RESTAURANTS', confidence: 92 };
  const padded = ` ${text} `;
  // Match mais longo vence: NOS CINEMAS é lazer (não NOS telecom),
  // UBER EATS é restaurante (não UBER transporte).
  let bestMono = null;
  let bestMulti = null;
  for (const token of new Set(text.split(' '))) {
    for (const candidate of LEXICON_BY_FIRST_TOKEN.get(token) || []) {
      if (!padded.includes(` ${candidate.kw} `)) continue;
      const best = candidate.mono ? bestMono : bestMulti;
      if (!best || candidate.kw.length > best.kw.length
        || (candidate.kw.length === best.kw.length && candidate.order < best.order)) {
        if (candidate.mono) bestMono = candidate; else bestMulti = candidate;
      }
    }
  }
  if (bestMono) return { semanticKey: bestMono.semanticKey, confidence: 92 };
  return bestMulti ? { semanticKey: bestMulti.semanticKey, confidence: 75 } : null;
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
