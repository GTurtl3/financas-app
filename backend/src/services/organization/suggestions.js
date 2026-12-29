// Motor de sugestões de organização (extraído de organizationService,
// ADR 006): mesma lógica e resultados; o serviço mantém a API pública.
import { getDatabase } from '../../db/database.js';
import * as ruleService from '../ruleService.js';
import { matchPortugueseEntitySpec, resolveSemanticCategoryId } from '../automationService.js';
import { normalizeText, merchantKey, descriptionKind } from '../../utils/merchant.js';
import { nameSimilarity, nameTokens } from '../../utils/nameMatch.js';
import { BRAND_CONFIDENCE, brandCategory, buildBrandHistory } from './brandHistory.js';

// --- Text helpers ---

function topEntry(counts) {
  let best = null;
  for (const [id, count] of counts) if (!best || count > best.count) best = { id, count };
  return best;
}

function confidenceFromHistory(best, total) {
  if (!best || total === 0) return 0;
  const share = best.count / total;
  const raw = Math.min(0.98, 0.45 + share * 0.4 + Math.min(best.count, 5) * 0.03);
  // Poucos exemplos não chegam ao limiar de aplicar-todas (>=0,80).
  const capped = best.count < 3 ? Math.min(raw, 0.79) : raw;
  return Math.round(capped * 100) / 100;
}

// Palavras inteiras: "ANA" não casa dentro de "BANANA".
function hasWords(normalized, pattern) {
  return ` ${normalized} `.includes(` ${pattern} `);
}

// Ganha a keyword mais longa; empate entre pessoas distintas é ambíguo e
// não se escolhe ninguém.
function keywordPerson(people, normalized) {
  let person = null;
  let length = 0;
  let ambiguous = false;
  for (const candidate of people) {
    for (const keyword of candidate.keywords) {
      if (keyword.length < length || !hasWords(normalized, keyword)) continue;
      if (keyword.length > length) { person = candidate; length = keyword.length; ambiguous = false; }
      else if (candidate.id !== person.id) ambiguous = true;
    }
  }
  return { person: ambiguous ? null : person, ambiguous };
}

// --- Data loading ---
export function loadTransactions(db) {
  return db.prepare(`SELECT t.id, t.account_id, t.category_id, t.person_id, t.date, t.amount,
      t.description, t.notes, t.type, t.source, t.external_hash, t.is_locked,
      a.name AS account_name, c.name AS category_name, p.name AS person_name
    FROM transactions t
    LEFT JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN people p ON p.id = t.person_id
    ORDER BY t.date DESC, t.id DESC`).all();
}


export function loadTagsByTransaction(db) {
  const map = new Map();
  for (const row of db.prepare('SELECT transaction_id, tag_id FROM transaction_tags').all()) {
    if (!map.has(row.transaction_id)) map.set(row.transaction_id, []);
    map.get(row.transaction_id).push(row.tag_id);
  }
  return map;
}

// Histórico por pessoa ligada: mesma contraparte categorizada de forma
// consistente sugere a categoria (faixa de revisão, nunca auto).
function buildPersonHistory(transactions) {
  const history = new Map();
  for (const tx of transactions) {
    if (!tx.person_id || !tx.category_id) continue;
    if (!history.has(tx.person_id)) history.set(tx.person_id, { total: 0, categories: new Map() });
    const entry = history.get(tx.person_id);
    entry.total += 1;
    entry.categories.set(tx.category_id, (entry.categories.get(tx.category_id) || 0) + 1);
  }
  return history;
}

function buildHistory(transactions, tagsByTx) {
  const history = new Map();
  for (const tx of transactions) {
    const key = merchantKey(tx.description);
    tx.merchant_key = key;
    if (!key) continue;
    if (!history.has(key)) history.set(key, { total: 0, categories: new Map(), people: new Map(), tags: new Map() });
    const entry = history.get(key);
    if (tx.category_id) { entry.total += 1; entry.categories.set(tx.category_id, (entry.categories.get(tx.category_id) || 0) + 1); }
    if (tx.person_id) entry.people.set(tx.person_id, (entry.people.get(tx.person_id) || 0) + 1);
    for (const tagId of tagsByTx.get(tx.id) || []) entry.tags.set(tagId, (entry.tags.get(tagId) || 0) + 1);
  }
  return history;
}

// --- Suggestions ---
// Categoria de despesa nunca vai para movimento positivo (reembolso/anulação
// de COMPRA) nem categoria de entrada para movimento negativo.
export function categoryFitsAmount(category, tx) {
  if (!category) return false;
  if (category.type === 'BOTH') return true;
  if (tx.amount < 0) return category.type === 'EXPENSE';
  if (tx.amount > 0) return category.type === 'INCOME';
  return category.type === tx.type;
}

function suggestForTransaction(tx, ctx) {
  const reasons = [];
  let categoryId = tx.category_id || null;
  let personId = tx.person_id || null;
  const tagIds = new Set(ctx.tagsByTx.get(tx.id) || []);
  let confidence = 0;

  const rule = ctx.matchRule(tx.description, tx.account_id);
  const ruleCategoryId = categoryFitsAmount(ctx.categories.get(rule.category_id), tx) ? rule.category_id : null;
  if (ruleCategoryId || rule.person_id || rule.tag_ids.length) {
    categoryId = categoryId || ruleCategoryId;
    personId = personId || rule.person_id;
    rule.tag_ids.forEach((id) => tagIds.add(id));
    confidence = Math.max(confidence, 1);
    reasons.push('RULE');
  }

  const key = tx.merchant_key ?? merchantKey(tx.description);
  // Normalizada uma vez por movimento (antes: até 5× por sugestão).
  const normalized = normalizeText(tx.description);
  const hist = ctx.history.get(key);
  let historyBest = null;
  let historyAmbiguous = false;
  if (hist) {
    const rankedCats = [...hist.categories.entries()]
      .filter(([id]) => categoryFitsAmount(ctx.categories.get(id), tx))
      .map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count);
    const bestCat = rankedCats[0] || null;
    historyBest = bestCat;
    historyAmbiguous = Boolean(rankedCats[1]
      && (bestCat.count - rankedCats[1].count) / Math.max(hist.total, 1) < 0.2);
    if (!categoryId && bestCat) {
      categoryId = bestCat.id;
      const historyConfidence = confidenceFromHistory(bestCat, hist.total);
      // Categoria é o campo principal: não herda 100% de regra só-tag/pessoa.
      confidence = confidence > 0 ? Math.min(confidence, Math.max(historyConfidence, 0.5)) : historyConfidence;
      if (reasons.includes('RULE') && !ruleCategoryId) confidence = historyConfidence;
      reasons.push('HISTORY');
    }
    const bestPerson = topEntry(hist.people);
    if (!personId && bestPerson) {
      personId = bestPerson.id;
      confidence = Math.max(confidence, confidenceFromHistory(bestPerson, Math.max(hist.total, bestPerson.count)));
      reasons.push('HISTORY');
    }
    for (const [tagId, count] of hist.tags) {
      if (count >= 2 && !tagIds.has(tagId)) { tagIds.add(tagId); reasons.push('TAG_HISTORY'); confidence = Math.max(confidence, 0.75); }
    }
  }

  if (tx.amount < 0 && tx.type === 'EXPENSE') {
    const spec = matchPortugueseEntitySpec(tx.description);
    // BK+loja é inequívoco: vence histórico errado (ex.: Transportes).
    const burgerKing = /\bBK\d{3,}\b/.test(normalized);
    if (spec) {
      const resolvedId = resolveSemanticCategoryId(spec.semanticKey, ctx.categoryList);
      const resolved = resolvedId ? ctx.categories.get(resolvedId) : null;
      const category = resolved && categoryFitsAmount(resolved, tx) ? resolved : null;
      if (category && category.id !== categoryId && (!categoryId || burgerKing)) {
        categoryId = category.id;
        confidence = Math.max(confidence, burgerKing ? 0.92 : spec.confidence / 100);
        reasons.push('KNOWN_ENTITY');
      } else if (category && category.id === categoryId && historyBest?.count >= 2
        && !historyAmbiguous && historyBest.count / Math.max(hist?.total || 1, 1) >= 0.8) {
        // Comerciante conhecido + histórico consistente a concordar:
        // evidência combinada chega ao limiar de automação segura.
        confidence = Math.max(confidence, 0.96);
        reasons.push('KNOWN_ENTITY');
      }
    }
  }

  if (!personId && ctx.aliases?.length) {
    const matches = ctx.aliases.filter((a) => a.match_type === 'STARTS_WITH'
      ? normalized.startsWith(a.normalized_pattern)
      : hasWords(normalized, a.normalized_pattern));
    const owners = new Set(matches.map((m) => m.person_id));
    if (owners.size === 1) {
      personId = [...owners][0];
      confidence = Math.max(confidence, 0.88);
      reasons.push('ALIAS');
    }
  }
  let ambiguousPerson = false;
  if (!personId) {
    const { person, ambiguous } = keywordPerson(ctx.peopleWithKeywords, normalized);
    ambiguousPerson = ambiguous;
    if (person) { personId = person.id; confidence = Math.max(confidence, 0.85); reasons.push('PERSON_KEYWORD'); }
  }

  if (!personId && key && !ambiguousPerson) {
    // Nome parecido/parcial: provável >=0,92; médio fica <0,80 para nunca
    // entrar no aplicar-todas sem confirmação manual do utilizador.
    const match = fuzzyPersonMatch(ctx, key);
    if (match) {
      personId = match.person.id;
      confidence = Math.max(confidence, match.confidence);
      reasons.push(match.score >= 0.92 ? 'NAME_SIMILAR' : 'NAME_PARTIAL');
    }
  }

  // Salário explícito no extrato: determinístico, categoria de entrada.
  if (tx.amount > 0 && tx.type === 'INCOME'
    && /\b(VENCIMENTO|SALARIO|ORDENADO)\b/.test(normalized)) {
    const salaryId = resolveSemanticCategoryId('SALARY', ctx.categoryList);
    const category = salaryId ? ctx.categories.get(salaryId) : null;
    if (category && categoryFitsAmount(category, tx) && (!categoryId || category.id === categoryId)) {
      categoryId = category.id;
      confidence = Math.max(confidence, 0.95);
      reasons.push('SALARY');
    }
  }

  // Entradas determinísticas além do salário: pensão/subsídio/bolsa/
  // dividendos/juros credores e anulações/reembolsos explícitos.
  if (tx.amount > 0 && !tx.category_id && !reasons.includes('RULE')) {
    const incomeSpec = /\b(ANULACAO|REEMBOLSO|ESTORNO|DEVOLUCAO)\b/.test(normalized)
      ? ['REFUNDS_SHARES', 0.92, 'REFUND_TEXT']
      : /\b(HONORARIOS|RECIBOS VERDES)\b/.test(normalized)
        ? ['WORK_BUSINESS', 0.9, 'WORK_INCOME']
        : /\b(PENSAO|SUBSIDIO|BOLSA|DIVIDENDOS?|JUROS CREDORES|RENDIMENTO)\b/.test(normalized)
          ? ['OTHER_INCOME', 0.9, 'OTHER_INCOME_TEXT'] : null;
    if (incomeSpec) {
      const id = resolveSemanticCategoryId(incomeSpec[0], ctx.categoryList);
      const category = id ? ctx.categories.get(id) : null;
      if (category && categoryFitsAmount(category, tx)) {
        categoryId = category.id;
        confidence = Math.max(confidence, incomeSpec[1]);
        reasons.push(incomeSpec[2]);
      }
    }
  }

  // Pessoa conhecida com histórico consistente (>=3, >=80%): sugere
  // em faixa de revisão (78), entra no lote confirmado, nunca auto.
  if (!categoryId && personId && !tx.category_id) {
    const entry = ctx.personHistory.get(personId);
    const best = entry ? topEntry(entry.categories) : null;
    if (best && entry.total >= 3 && best.count / entry.total >= 0.8
      && categoryFitsAmount(ctx.categories.get(best.id), tx)) {
      categoryId = best.id;
      confidence = Math.max(confidence, 0.78);
      reasons.push('PERSON_HISTORY');
    }
  }

  // Variante de comerciante: chave contida/contém chave categorizada
  // consistente (>=3, >=80%, categoria única). Faixa de revisão (78).
  if (!categoryId && key && !tx.category_id && !reasons.includes('RULE')) {
    const keyTokens = new Set(key.split(' '));
    let best = null;
    const candidateKeys = new Set();
    for (const token of keyTokens) {
      for (const histKey of ctx.historyByToken.get(token) || []) candidateKeys.add(histKey);
      if (token.length >= 5) {
        for (const histKey of ctx.historyByPrefix?.get(token.slice(0, 5)) || []) candidateKeys.add(histKey);
      }
    }
    for (const histKey of candidateKeys) {
      const entry = ctx.history.get(histKey);
      if (histKey === key || entry.total < 3) continue;
      const histTokens = histKey.split(' ');
      const overlap = histTokens.filter((w) => keyTokens.has(w)
        || [...keyTokens].some((k) => Math.min(w.length, k.length) >= 5
          && (w.startsWith(k) || k.startsWith(w)))).length;
      const containment = overlap / Math.min(histTokens.length, keyTokens.size);
      if (containment < 1 || overlap < 2) continue;
      const top = topEntry(entry.categories);
      if (!top || top.count / entry.total < 0.8) continue;
      if (!categoryFitsAmount(ctx.categories.get(top.id), tx)) continue;
      if (best && best.categoryId !== top.id) { best = null; break; }
      if (!best || entry.total > best.total) best = { categoryId: top.id, total: entry.total };
    }
    if (best) {
      categoryId = best.categoryId;
      confidence = Math.max(confidence, 0.78);
      reasons.push('MERCHANT_VARIANT');
    }
  }

  const kind = descriptionKind(tx.description, normalized);
  if (kind === 'CASH_WITHDRAWAL' && !categoryId && tx.type === 'EXPENSE' && tx.amount < 0) {
    const cashId = resolveSemanticCategoryId('CASH_ATM', ctx.categoryList);
    const category = cashId ? ctx.categories.get(cashId) : null;
    if (category) { categoryId = category.id; confidence = Math.max(confidence, 0.92); reasons.push('CASH_WITHDRAWAL'); }
  }
  if (kind === 'TRANSFER_TEXT' && personId) reasons.push('TRANSFER_TEXT');

  if (normalized.includes('MB WAY') || normalized.includes('MBWAY')) {
    const mbway = ctx.mbwayTag;
    if (mbway && !tagIds.has(mbway.id)) { tagIds.add(mbway.id); confidence = Math.max(confidence, 0.9); reasons.push('MBWAY'); }
  }

  // TRF/MB Way entre pessoas nunca sugere Impostos/comerciante por
  // histórico/ML: sem regra explícita, a sugestão é Transferências
  // entre Pessoas (faixa de revisão, nunca auto-aplica no motor).
  const consistentHistory = Boolean(personId) && historyBest?.count >= 3
    && historyBest.count / Math.max(hist?.total || 1, 1) >= 0.8;
  const deterministic = reasons.some((r) => ['KNOWN_ENTITY', 'SALARY',
    'REFUND_TEXT', 'WORK_INCOME', 'OTHER_INCOME_TEXT'].includes(r));
  if (kind === 'TRANSFER_TEXT' && !reasons.includes('RULE') && !deterministic
    && !reasons.includes('PERSON_HISTORY') && !consistentHistory && !tx.category_id) {
    const peopleId = resolveSemanticCategoryId('PEOPLE_TRANSFERS', ctx.categoryList);
    const category = peopleId ? ctx.categories.get(peopleId) : null;
    if (category && categoryFitsAmount(category, tx)) {
      categoryId = category.id;
      // Faixa de revisão (70-79): nunca aplicar-todas, sobretudo com
      // pessoa fuzzy/parcial associada.
      confidence = 0.75;
      reasons.push('TRANSFER_PEOPLE');
    } else if (categoryId) {
      // Sem categoria de transferências na BD: melhor nenhuma sugestão
      // do que uma errada (ex.: Impostos a 79%).
      categoryId = null;
      confidence = Math.min(confidence, 0.5);
    }
  }

  // Último recurso: só quando nada mais disse nada sobre o movimento.
  if (!categoryId && !tx.is_locked
    && reasons.every((r) => ['MBWAY', 'ALIAS', 'PERSON_KEYWORD', 'NAME_SIMILAR', 'NAME_PARTIAL', 'TAG_HISTORY'].includes(r))) {
    const brandId = brandCategory(ctx.brands, tx, key);
    if (brandId && categoryFitsAmount(ctx.categories.get(brandId), tx)) {
      categoryId = brandId;
      confidence = BRAND_CONFIDENCE;
      reasons.push('BRAND_HISTORY');
    }
  }

  if (tx.is_locked) categoryId = tx.category_id || null;
  const changed = categoryId !== tx.category_id || personId !== tx.person_id ||
    [...tagIds].some((id) => !(ctx.tagsByTx.get(tx.id) || []).includes(id));
  if (!changed) return null;
  return {
    transaction_id: tx.id, date: tx.date, amount: tx.amount, description: tx.description,
    keyword: key, category_id: categoryId, category_name: ctx.categories.get(categoryId)?.name || null,
    person_id: personId, person_name: ctx.peopleById.get(personId)?.name || null,
    tag_ids: [...tagIds], tag_names: [...tagIds].map((id) => ctx.tagsById.get(id)?.name).filter(Boolean),
    confidence, reasons: [...new Set(reasons)],
    history_count: historyBest?.count || 0,
    history_share: hist?.total ? Math.round((historyBest?.count || 0) / hist.total * 100) / 100 : 0,
    ambiguous: historyAmbiguous
  };
}

function buildPeopleNameIndex(peopleWithKeywords) {
  const index = new Map();
  const add = (key, person) => {
    if (!key) return;
    if (!index.has(key)) index.set(key, new Set());
    index.get(key).add(person);
  };
  for (const person of peopleWithKeywords) {
    for (const label of [person.name, ...(person.keywords || [])]) {
      const tokens = nameTokens(label);
      for (const token of tokens) { add(token, person); add(token.slice(0, 3), person); }
      if (tokens.length >= 2) add(tokens.map((w) => w[0]).join(''), person);
    }
  }
  return index;
}

function fuzzyPersonMatch(ctx, key) {
  if (ctx.fuzzyCache.has(key)) return ctx.fuzzyCache.get(key);
  const candidates = new Set();
  for (const token of nameTokens(key)) {
    for (const lookup of [token, token.slice(0, 3)]) {
      for (const person of ctx.peopleNameIndex.get(lookup) || []) candidates.add(person);
    }
  }
  const scored = [...candidates].map((person) => ({
    person,
    score: Math.max(nameSimilarity(key, person.name).score,
      ...(person.keywords || []).map((keyword) => nameSimilarity(key, keyword).score))
  })).filter((entry) => entry.score >= 0.78).sort((a, b) => b.score - a.score);
  let result = null;
  if (scored.length) {
    const [best, second] = scored;
    const ambiguous = second && best.score - second.score < 0.03;
    result = {
      person: best.person, score: best.score,
      confidence: ambiguous ? 0.7 : best.score >= 0.92 ? Math.min(0.9, best.score) : Math.min(0.79, best.score)
    };
  }
  ctx.fuzzyCache.set(key, result);
  return result;
}

export function computeAllSuggestions() {
  const db = getDatabase();
  const transactions = loadTransactions(db);
  const tagsByTx = loadTagsByTransaction(db);
  const categories = new Map(db.prepare('SELECT * FROM categories').all().map((c) => [c.id, c]));
  const people = db.prepare('SELECT * FROM people').all();
  const tags = db.prepare('SELECT * FROM tags').all();
  const ctx = {
    tagsByTx, categories, categoryList: [...categories.values()], people, tags,
    matchRule: ruleService.createRuleMatcher(),
    categoriesByNormalizedName: new Map([...categories.values()].map((c) => [normalizeText(c.name), c])),
    peopleWithKeywords: people.map((p) => ({
      ...p,
      keywords: (p.match_keywords || p.name).split(',').map(normalizeText).filter((k) => k.length >= 3)
    })),
    mbwayTag: tags.find((t) => normalizeText(t.name) === 'MBWAY') || null,
    peopleById: new Map(people.map((p) => [p.id, p])),
    tagsById: new Map(tags.map((t) => [t.id, t])),
    history: buildHistory(transactions, tagsByTx),
    personHistory: buildPersonHistory(transactions),
    fuzzyCache: new Map()
  };
  // Depois de buildHistory: reutiliza tx.merchant_key.
  ctx.historyByToken = new Map();
  for (const histKey of ctx.history.keys()) {
    for (const token of histKey.split(' ')) {
      if (!ctx.historyByToken.has(token)) ctx.historyByToken.set(token, []);
      ctx.historyByToken.get(token).push(histKey);
    }
  }
  try { ctx.aliases = db.prepare('SELECT * FROM entity_aliases').all(); } catch { ctx.aliases = []; }
  ctx.historyByPrefix = new Map();
  for (const histKey of ctx.history.keys()) {
    for (const token of histKey.split(' ')) {
      if (token.length < 5) continue;
      const prefix = token.slice(0, 5);
      if (!ctx.historyByPrefix.has(prefix)) ctx.historyByPrefix.set(prefix, []);
      ctx.historyByPrefix.get(prefix).push(histKey);
    }
  }
  ctx.brands = buildBrandHistory(transactions);
  ctx.peopleNameIndex = buildPeopleNameIndex(ctx.peopleWithKeywords);
  const allSuggestions = transactions
    .map((tx) => suggestForTransaction(tx, ctx)).filter(Boolean)
    .sort((a, b) => b.confidence - a.confidence);
  return { db, transactions, allSuggestions };
}
