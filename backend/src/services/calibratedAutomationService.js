// Motor calibrado risco/valor (PR3 categorização): confiança Laplace,
// Naive Bayes local JS puro (teto 84 sozinho), matriz de auto-aplicação
// por classe/valor, circuit breaker, fila de exceções por impacto,
// backtest temporal e auto-pause por correções. Zero dependências novas;
// movimentos is_locked/categorizados nunca são tocados pela automação.
import { getDatabase } from '../db/database.js';
import { descriptionKind, isChannelKey, merchantKey, normalizeText, opaqueGroupKey } from '../utils/merchant.js';
import { categoryFitsAmount } from './organization/suggestions.js';
import { matchPortugueseEntitySpec, resolveSemanticCategoryId } from './automationService.js';
import { createHttpError } from '../utils/validation.js';
import { classifyKind, isCapitalLike } from './correspondenceGraphService.js';
import {
  applyOrganizationSuggestions, classifyUncategorizedGroup,
  computeAllSuggestionsForAutomation, undoOrganizationBatch
} from './organizationService.js';

// --- Confiança calibrada ---
export function laplaceConfidence(agree, total) {
  if (!total) return 0;
  return Math.min(95, Math.round(100 * (agree + 1) / (total + 2)));
}

// Margem Top1-Top2 < 15pp => ambíguo (exceção obrigatória).
export function scoreCandidates(candidates) {
  const sorted = [...candidates].sort((a, b) => b.confidence - a.confidence);
  const top = sorted[0] || null;
  const second = sorted[1] || null;
  const margin = top ? top.confidence - (second?.confidence || 0) : 0;
  return { top, second, margin, ambiguous: Boolean(top && second && margin < 15) };
}

// --- Naive Bayes local (tokens da chave comerciante, só is_locked) ---
// Features estruturais universais (tipo/sinal/canal/prefixo/faixa de
// valor/bigramas) além dos tokens do comerciante: descrições bancárias
// genéricas ganham contexto sem memorizar pessoas. Sem chave de
// comerciante (opaco) continua null: tipo sozinho não é categoria.
function tokensOf(row) {
  const description = typeof row === 'string' ? row : row?.description;
  const key = merchantKey(description);
  const tokens = key.split(' ').filter((w) => w.length >= 3);
  if (!tokens.length) return [];
  const amount = typeof row === 'object' ? Number(row.amount) : NaN;
  const features = [...tokens,
    `KIND_${descriptionKind(description)}`,
    `PREFIX_${normalizeText(description).split(' ')[0] || 'OUTRO'}`,
    `CHAN_${isChannelKey(key) ? 'SIM' : 'NAO'}`];
  if (Number.isFinite(amount) && amount !== 0) {
    const abs = Math.abs(amount);
    features.push(`SIGN_${amount < 0 ? 'OUT' : 'IN'}`,
      `AMT_${abs < 1000 ? 'LT10' : abs < 5000 ? '10_50' : abs < 10000 ? '50_100' : abs < 50000 ? '100_500' : '500P'}`);
  }
  for (let i = 0; i < tokens.length - 1; i += 1) features.push(`${tokens[i]}_${tokens[i + 1]}`);
  // Char 4-grams (variantes truncadas) + dia do mês em bandas:
  // evidência fraca, ML continua só sugestão com teto 84.
  for (const token of tokens) {
    if (token.length >= 6) features.push(`C4_${token.slice(0, 4)}`, `C4_${token.slice(-4)}`);
  }
  const day = Number(String(row?.date || '').slice(8, 10));
  if (day >= 1 && day <= 31) features.push(`DOM_${day <= 10 ? '1_10' : day <= 20 ? '11_20' : '21_31'}`);
  return [...new Set(features)];
}

export function trainNaiveBayes(rows) {
  const classes = new Map();
  const vocab = new Set();
  for (const row of rows) {
    if (!row.category_id) continue;
    if (!classes.has(row.category_id)) {
      classes.set(row.category_id, { docs: 0, tokens: new Map(), totalTokens: 0 });
    }
    const cls = classes.get(row.category_id);
    const weight = row.weight || 1;
    cls.docs += weight;
    for (const token of tokensOf(row)) {
      vocab.add(token);
      cls.tokens.set(token, (cls.tokens.get(token) || 0) + weight);
      cls.totalTokens += weight;
    }
  }
  return { classes, vocabSize: Math.max(vocab.size, 1), totalDocs: rows.reduce((a, r) => a + (r.weight || 1), 0) };
}

export function predictNaiveBayes(model, row) {
  const tokens = tokensOf(row);
  if (!tokens.length || model.classes.size < 2) return null;
  const scored = [];
  for (const [categoryId, cls] of model.classes) {
    let logP = Math.log(cls.docs / model.totalDocs);
    for (const token of tokens) {
      logP += Math.log(((cls.tokens.get(token) || 0) + 1)
        / (cls.totalTokens + model.vocabSize));
    }
    scored.push({ category_id: categoryId, logP });
  }
  scored.sort((a, b) => b.logP - a.logP);
  const max = scored[0].logP;
  const weights = scored.map((s) => Math.exp(s.logP - max));
  const sum = weights.reduce((a, b) => a + b, 0);
  const candidates = scored.map((s, i) => ({
    category_id: s.category_id,
    // Teto rígido 84: ML sozinho nunca auto-aplica no modo equilibrado.
    confidence: Math.min(84, Math.round(100 * weights[i] / sum))
  }));
  const { top, margin, ambiguous } = scoreCandidates(candidates);
  return { ...top, margin, ambiguous, candidates, reasons: ['ML_LOCAL'] };
}

// --- Matriz risco/valor (substitui teto plano >=95%/<1000 EUR) ---
const RISK_MATRIX = {
  DUPLICATE: { threshold: 100, capCents: Infinity },
  OWN_INTERNAL_TRANSFER: { threshold: 95, capCents: 1000000 },
  SALARY_INCOME: { threshold: 95, capCents: Infinity },
  BANK_FEE_INTEREST: { threshold: 92, capCents: 25000 },
  ATM_WITHDRAWAL: { threshold: 92, capCents: 25000 },
  RECURRING: { threshold: 90, capCents: 100000 },
  REIMBURSEMENT: { threshold: 95, capCents: 50000 },
  THIRD_PARTY_PASSTHROUGH: { threshold: 96, capCents: 30000 }
};

export function riskDecision(kind, amountCents, confidence) {
  const abs = Math.abs(amountCents);
  const rule = RISK_MATRIX[kind];
  if (rule) {
    return {
      auto: confidence >= rule.threshold && abs <= rule.capCents,
      threshold: rule.threshold, cap_cents: rule.capCents === Infinity ? null : rule.capCents
    };
  }
  // MERCHANT_EXPENSE / desconhecido: limiar sobe com o valor.
  if (abs >= 50000) return { auto: false, threshold: 100, cap_cents: 50000 };
  const threshold = abs < 10000 ? 90 : 95;
  return { auto: confidence >= threshold, threshold, cap_cents: 50000 };
}

// Confiança calibrada de uma sugestão existente (0-100).
function calibratedConfidence(suggestion) {
  if (suggestion.reasons.includes('RULE')) return 98;
  if (suggestion.reasons.includes('HISTORY') && suggestion.history_count >= 3) {
    const total = suggestion.history_share > 0
      ? Math.round(suggestion.history_count / suggestion.history_share)
      : suggestion.history_count;
    const laplace = laplaceConfidence(suggestion.history_count, total);
    if (suggestion.reasons.includes('KNOWN_ENTITY')) return Math.max(laplace, 96);
    // Historico consistente (>=3, partilha >=80%): Laplace puro (3/3=80)
    // ficava sempre abaixo do limiar 90 e o motor aplicava zero na BD real.
    // A confianca da sugestao ja penaliza poucos exemplos; teto 94.
    // Histórico forte (>=5 exemplos, partilha >=90%): evidência suficiente
    // para o limiar de 100-500 EUR (95); teto de valor mantém-se.
    if (suggestion.history_count >= 5 && suggestion.history_share >= 0.9) {
      return Math.max(laplace, 96);
    }
    if (suggestion.history_share >= 0.8) {
      return Math.max(laplace, Math.min(94, Math.round(suggestion.confidence * 100)));
    }
    return laplace;
  }
  return Math.round(suggestion.confidence * 100);
}

function loadLockedCategorized(db) {
  return db.prepare(`SELECT id, date, amount, description, category_id
    FROM transactions WHERE is_locked = 1 AND category_id IS NOT NULL
    ORDER BY date, id`).all();
}

// Treino ML: bloqueados (peso 1) + categorizados confirmados por
// regra/decisão de grupo/sugestão aceite (peso 0.5). Sem isto, quem
// categorizou em lote (não locked) tinha ML cego e 1393 sem sugestão.
// ML continua teto 84: nunca auto-aplica sozinho.
function loadTrainingCategorized(db) {
  return db.prepare(`SELECT id, date, amount, description, category_id,
      CASE WHEN is_locked = 1 THEN 1
        WHEN classification_source IN ('rule', 'suggestion', 'manual') THEN 0.5
        ELSE 0.25 END AS weight
    FROM transactions WHERE category_id IS NOT NULL
      AND (is_locked = 1 OR classification_source IN
        ('rule', 'suggestion', 'manual', 'auto', 'import_heuristic'))
    ORDER BY date, id`).all();
}

// --- Backtest local ---
export function backtestRows(rows) {
  const locked = rows.filter((r) => r.category_id)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.id - b.id);
  if (locked.length < 30) {
    return { status: 'INSUFFICIENT_LOCKED_DATA', locked_count: locked.length };
  }
  const split = Math.floor(locked.length * 0.7);
  const model = trainNaiveBayes(locked.slice(0, split));
  const test = locked.slice(split);
  let predicted = 0; let correct = 0; let falsePositiveCents = 0;
  const bands = {};
  for (const row of test) {
    const pred = predictNaiveBayes(model, row);
    if (!pred) continue;
    predicted += 1;
    const band = pred.confidence >= 80 ? '80-84' : pred.confidence >= 60 ? '60-79' : '<60';
    bands[band] = bands[band] || { predicted: 0, correct: 0 };
    bands[band].predicted += 1;
    if (pred.category_id === row.category_id) { correct += 1; bands[band].correct += 1; }
    else falsePositiveCents += Math.abs(row.amount);
  }
  return {
    status: 'OK',
    locked_count: locked.length,
    train_count: split,
    test_count: test.length,
    precision: predicted ? Number((correct / predicted).toFixed(4)) : null,
    recall: test.length ? Number((correct / test.length).toFixed(4)) : null,
    coverage: test.length ? Number((predicted / test.length).toFixed(4)) : null,
    false_positive_cents: falsePositiveCents,
    by_confidence_band: bands
  };
}

export function getBacktest() {
  const db = getDatabase();
  const locked = loadLockedCategorized(db);
  const result = backtestRows(locked);
  if (result.status !== 'INSUFFICIENT_LOCKED_DATA') return result;
  // Cold start: dry-run coverage das camadas determinísticas + amostras.
  const { transactions, allSuggestions } = computeAllSuggestionsForAutomation();
  const uncat = transactions.filter((tx) => !tx.category_id);
  const suggestionById = new Map(allSuggestions.map((s) => [s.transaction_id, s]));
  const coverage = { rule: 0, history: 0, known_entity: 0, kind_only: 0, opaque: 0 };
  const samples = [];
  for (const tx of uncat) {
    const s = suggestionById.get(tx.id);
    let layer = 'opaque';
    if (s?.reasons.includes('RULE')) layer = 'rule';
    else if (s?.reasons.includes('HISTORY')) layer = 'history';
    else if (s?.reasons.includes('KNOWN_ENTITY')) layer = 'known_entity';
    else if (classifyKind(tx).kind) layer = 'kind_only';
    coverage[layer] += 1;
    if (samples.length < 5 && layer !== 'opaque') {
      samples.push({ transaction_id: tx.id, layer, amount_cents: tx.amount });
    }
  }
  return { ...result, dry_run: { uncategorized: uncat.length, coverage, samples } };
}

// --- Auto-pause por correções ---
export function autoPauseRules(db = getDatabase()) {
  const paused = [];
  const rules = db.prepare(
    'SELECT id FROM categorization_rules WHERE auto_apply_enabled = 1').all();
  for (const rule of rules) {
    const recent = db.prepare(`SELECT feedback_type FROM classification_feedback
      WHERE rule_id = ? ORDER BY created_at DESC, id DESC LIMIT 20`).all(rule.id);
    const corrected = recent.filter((r) => r.feedback_type === 'CORRECTED').length;
    const rate = recent.length ? corrected / recent.length : 0;
    if (corrected >= 2 || (recent.length >= 5 && rate > 0.1)) {
      db.prepare(`UPDATE categorization_rules
        SET auto_apply_enabled = 0, paused_reason = 'HIGH_CORRECTION_RATE'
        WHERE id = ?`).run(rule.id);
      paused.push(rule.id);
    }
  }
  return paused;
}

// --- Fila de exceções ordenada por impacto EUR (cursor) ---
export function getExceptions({ cursor = null, limit = 50 } = {}) {
  const db = getDatabase();
  const capitalCategory = db.prepare(
    "SELECT id FROM categories WHERE name IN ('Poupança e Investimento','Crédito e Dívidas') ORDER BY CASE name WHEN 'Poupança e Investimento' THEN 0 ELSE 1 END LIMIT 1").get();
  const { transactions, allSuggestions } = computeAllSuggestionsForAutomation();
  const suggestionById = new Map(allSuggestions.map((s) => [s.transaction_id, s]));
  const groups = new Map();
  for (const tx of transactions) {
    if (tx.category_id || tx.is_locked) continue;
    if (['TRANSFER', 'REFUND', 'DEBT_SETTLEMENT'].includes(tx.type)) continue;
    const key = merchantKey(tx.description) || opaqueGroupKey(tx.description) || `OPACO:${classifyKind(tx).kind || 'SEM_TIPO'}`;
    if (!groups.has(key)) {
      groups.set(key, {
        group_key: key, count: 0, total_cents: 0, transaction_ids: [],
        suggested_category_id: null, confidence: 0, reasons: [], guidance: null,
        sample_descriptions: [], votes: new Map()
      });
    }
    const group = groups.get(key);
    group.count += 1;
    group.total_cents += Math.abs(tx.amount);
    if (group.transaction_ids.length < 20) group.transaction_ids.push(tx.id);
    if (isCapitalLike(tx)) {
      group.guidance = 'CAPITAL_LIKE';
      if (capitalCategory && !group.suggested_category_id) {
        group.suggested_category_id = capitalCategory.id;
        group.confidence = Math.max(group.confidence, 75);
        group.reasons = ['CAPITAL_LIKE'];
      }
    } else if (Math.abs(tx.amount) >= 50000 && !group.guidance) {
      group.guidance = 'LARGE_AMOUNT';
    }
    if (group.sample_descriptions.length < 3
      && !group.sample_descriptions.includes(tx.description)) {
      group.sample_descriptions.push(tx.description);
    }
    const s = suggestionById.get(tx.id);
    if (s?.category_id) {
      const vote = group.votes.get(s.category_id)
        || { count: 0, confidence: 0, reasons: s.reasons };
      vote.count += 1;
      vote.confidence = Math.max(vote.confidence, calibratedConfidence(s));
      group.votes.set(s.category_id, vote);
    }
  }
  for (const group of groups.values()) {
    const ranked = [...group.votes.entries()]
      .map(([id, v]) => ({ id, ...v })).sort((a, b) => b.count - a.count);
    const [best, second] = ranked;
    // Só sugere se a maioria dos movimentos do grupo concorda; um
    // movimento confiante não decide um grupo heterogéneo.
    if (best && best.count / group.count >= 0.6
      && (!second || best.count > second.count)) {
      group.suggested_category_id = best.id;
      group.confidence = best.confidence;
      group.reasons = best.reasons;
      group.agreement_count = best.count;
    } else if (!group.suggested_category_id) {
      group.confidence = 0;
      group.agreement_count = best?.count || 0;
    }
    delete group.votes;
  }
  // Progresso para a meta de movimentos: mais movimentos por decisão
  // primeiro; impacto EUR desempata. Opaco genérico continua no fim.
  const weighted = [...groups.values()].map((g) => ({
    ...g, impact_cents: g.total_cents
  })).sort((a, b) => Number(a.group_key.startsWith('OPACO:'))
    - Number(b.group_key.startsWith('OPACO:'))
    || b.count - a.count || b.impact_cents - a.impact_cents
    || a.group_key.localeCompare(b.group_key));
  let start = 0;
  if (cursor) {
    const decoded = Buffer.from(String(cursor), 'base64url').toString('utf8');
    const idx = weighted.findIndex((g) => g.group_key === decoded);
    if (idx < 0) throw createHttpError(400, 'Cursor de exceções inválido.');
    start = idx + 1;
  }
  const totalMovements = weighted.reduce((n, g) => n + g.count, 0);
  let cumulative = 0;
  weighted.forEach((g, index) => {
    cumulative += g.count;
    g.decision_rank = index + 1;
    g.cumulative_movements = cumulative;
    g.cumulative_pct = totalMovements ? Math.round((cumulative / totalMovements) * 1000) / 10 : 100;
  });
  const decisionsTo = (pct) => {
    const target = totalMovements * pct;
    return weighted.findIndex((g) => g.cumulative_movements >= target) + 1 || weighted.length;
  };
  // Movimentos cobertos ao atingir cada limiar (para a UI mostrar
  // cobertos/restantes, não só decisões — 90% e 100% podem pedir as
  // mesmas decisões quando o último grupo é grande/opaco).
  const movementsTo = (pct) => {
    const decisions = decisionsTo(pct);
    return decisions > 0 ? (weighted[decisions - 1]?.cumulative_movements ?? totalMovements) : 0;
  };
  const pageSize = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const page = weighted.slice(start, start + pageSize);
  const hasMore = start + pageSize < weighted.length;
  return {
    exceptions: page,
    total_groups: weighted.length,
    guided: {
      decisions_remaining: weighted.length,
      total_movements: totalMovements,
      impact_cents: weighted.reduce((n, g) => n + g.impact_cents, 0),
      top_5_movements: weighted.slice(0, 5).reduce((n, g) => n + g.count, 0),
      top_10_movements: weighted.slice(0, 10).reduce((n, g) => n + g.count, 0),
      decisions_to_80_pct: decisionsTo(0.8),
      decisions_to_90_pct: decisionsTo(0.9),
      decisions_to_100_pct: weighted.length,
      movements_to_80_pct: movementsTo(0.8),
      movements_to_90_pct: movementsTo(0.9),
      movements_to_100_pct: totalMovements
    },
    next_cursor: hasMore
      ? Buffer.from(page[page.length - 1].group_key).toString('base64url') : null
  };
}

// --- Run calibrado com circuit breaker ---
export function runCalibratedAutomation(payload = {}) {
  const db = getDatabase();
  autoPauseRules(db);
  const { transactions, allSuggestions } = computeAllSuggestionsForAutomation();
  const suggestionById = new Map(allSuggestions.map((s) => [s.transaction_id, s]));
  const model = trainNaiveBayes(loadTrainingCategorized(db));
  const eligible = [];
  const exceptions = {
    below_threshold: 0, ambiguous: 0, large_amount: 0, locked: 0, ml_only: 0, no_suggestion: 0
  };
  let impactCents = 0;
  for (const tx of transactions) {
    if (tx.category_id || ['TRANSFER', 'REFUND', 'DEBT_SETTLEMENT'].includes(tx.type)) continue;
    if (tx.is_locked) { exceptions.locked += 1; continue; }
    const s = suggestionById.get(tx.id);
    const kind = classifyKind(tx).kind;
    let categoryId = s?.category_id || null;
    let confidence = s ? calibratedConfidence(s) : 0;
    let mlOnly = false;
    if (!categoryId) {
      const pred = predictNaiveBayes(model, tx);
      if (pred && !pred.ambiguous) {
        categoryId = pred.category_id;
        confidence = pred.confidence;
        mlOnly = true;
      }
    }
    if (!categoryId) { exceptions.no_suggestion += 1; continue; }
    // Transferência/MB Way nunca auto como despesa: só regra explícita
    // do utilizador pode classificá-la sem revisão (capital/TRF).
    if ((descriptionKind(tx.description) === 'TRANSFER_TEXT'
      || isChannelKey(merchantKey(tx.description)))
      && !s?.reasons.includes('RULE')) {
      exceptions.below_threshold += 1; continue;
    }
    if (s?.ambiguous) { exceptions.ambiguous += 1; continue; }
    if (mlOnly) { exceptions.ml_only += 1; continue; }
    const decision = riskDecision(kind, tx.amount, confidence);
    if (!decision.auto) {
      if (Math.abs(tx.amount) > (decision.cap_cents ?? Infinity)) exceptions.large_amount += 1;
      else exceptions.below_threshold += 1;
      continue;
    }
    eligible.push({
      transaction_id: tx.id, category_id: categoryId, person_id: null,
      tag_ids: [], keyword: s.keyword, reasons: s.reasons,
      confidence, kind
    });
    if (kind !== 'OWN_INTERNAL_TRANSFER') impactCents += Math.abs(tx.amount);
  }
  const remainingUncategorized = () => db.prepare(
    'SELECT COUNT(*) AS n FROM transactions WHERE category_id IS NULL').get().n;
  const needsConfirmation = eligible.length > 200 || impactCents > 1000000;
  if (needsConfirmation && payload.confirm !== true) {
    return {
      status: 'NEEDS_CONFIRMATION', applied: 0, eligible: eligible.length,
      impact_cents: impactCents, exceptions,
      remaining_uncategorized: remainingUncategorized(),
      hint: 'Repete com confirm=true (e Idempotency-Key) para aplicar o lote.'
    };
  }
  const applied = eligible.length
    ? applyOrganizationSuggestions(
      { items: eligible, learn: payload.learn === true }, { auto: true })
    : { applied: 0, batch_id: null, learned_rules: 0 };
  let runId = null;
  if (applied.batch_id) {
    const run = db.prepare(`INSERT INTO automation_runs
      (trigger_source, mode, status, summary_json, total_affected, exceptions_count, audit_log_id)
      VALUES ('MANUAL_RUN', 'BALANCED', 'APPLIED', ?, ?, ?, ?)`)
      .run(JSON.stringify({ impact_cents: impactCents, exceptions }),
        applied.applied,
        Object.values(exceptions).reduce((a, b) => a + b, 0),
        applied.batch_id);
    runId = Number(run.lastInsertRowid);
  }
  return {
    status: 'APPLIED', ...applied, run_id: runId,
    eligible: eligible.length, impact_cents: impactCents, exceptions,
    // Contagem pós-execução da BD: UI nunca mostra o valor pré-run.
    remaining_uncategorized: remainingUncategorized()
  };
}


// --- Revisão em lote de sugestões >=70% (preview + confirmação + undo) ---
// Nunca auto silencioso: sem confirm=true devolve só o preview agrupado.
// O servidor recalcula os candidatos ao aplicar; o cliente só pode excluir
// grupos do preview, nunca injetar movimentos/categorias.
const BATCH_MIN_CONFIDENCE = 70;
const BATCH_MAX_TX_CENTS = 50000;
const TRANSFER_SAFE_CATEGORIES = new Set([
  'Transferências entre Pessoas', 'Reembolsos e Partilhas'
]);

function collectBatchCandidates(db) {
  const { transactions, allSuggestions } = computeAllSuggestionsForAutomation();
  const suggestionById = new Map(allSuggestions.map((s) => [s.transaction_id, s]));
  const model = trainNaiveBayes(loadTrainingCategorized(db));
  const categories = new Map(db.prepare('SELECT id, name, type FROM categories').all()
    .map((c) => [c.id, c]));
  const categoryName = new Map([...categories].map(([id, c]) => [id, c.name]));
  const items = [];
  for (const tx of transactions) {
    if (tx.category_id || tx.is_locked) continue;
    if (['TRANSFER', 'REFUND', 'DEBT_SETTLEMENT'].includes(tx.type)) continue;
    if (Math.abs(tx.amount) >= BATCH_MAX_TX_CENTS) continue;
    const s = suggestionById.get(tx.id);
    let categoryId = s?.category_id || null;
    let confidence = s ? calibratedConfidence(s) : 0;
    let source = 'GROUP';
    if (s?.ambiguous) continue;
    if (!categoryId || confidence < BATCH_MIN_CONFIDENCE) {
      const pred = predictNaiveBayes(model, tx);
      const compatible = pred?.candidates?.find((c) =>
        categoryFitsAmount(categories.get(c.category_id), tx));
      if (pred && !pred.ambiguous && compatible && compatible.confidence > confidence) {
        categoryId = compatible.category_id;
        confidence = compatible.confidence;
        source = 'ML';
      }
    }
    // Léxico inequívoco (92) vence ML/grupo: ISLA é educação e
    // supermercado/padaria é alimentação, nunca Compras genérico.
    // Regra explícita do utilizador continua a vencer o léxico.
    if (!s?.reasons.includes('RULE')) {
      const spec = matchPortugueseEntitySpec(tx.description);
      if (spec && spec.confidence >= 92) {
        const lexId = resolveSemanticCategoryId(spec.semanticKey, [...categories.values()]);
        if (lexId && categoryFitsAmount(categories.get(lexId), tx)) {
          categoryId = lexId; confidence = Math.max(confidence, spec.confidence); source = 'GROUP';
        }
      }
    }
    const assistedHistory = confidence >= 60 && s?.reasons.includes('HISTORY')
      && s.history_count >= 2 && s.history_share >= 0.8;
    if (!categoryId || (confidence < BATCH_MIN_CONFIDENCE && !assistedHistory)) continue;
    if (assistedHistory && confidence < BATCH_MIN_CONFIDENCE) source = 'HISTORY';
    // Preview nunca promete o que o apply recusa: categoria tem de
    // combinar com sinal/tipo (reembolso positivo != categoria despesa).
    if (!categoryFitsAmount(categories.get(categoryId), tx)) continue;
    // Canal sem sub-comerciante (PAYPAL EUROPE) não é categoria nem
    // transferência entre pessoas: fica para exceção manual.
    const groupKey0 = merchantKey(tx.description);
    if (isChannelKey(groupKey0)) continue;
    // Empresa (LDA/SA/UNIPESSOAL...) e nome único tipo self (DAVID)
    // nunca são Transferências entre Pessoas em lote: exceção manual.
    if (categoryName.get(categoryId) === 'Transferências entre Pessoas') {
      const tokens = groupKey0.split(' ').filter(Boolean);
      const company = tokens.some((w) => ['LDA', 'SA', 'UNIPESSOAL', 'SGPS', 'CRL', 'ACE', 'EIM'].includes(w));
      if (company || tokens.length < 2) continue;
    }
    // TRF/MB Way só entra se a categoria for de transferências/reembolsos
    // ou houver regra explícita do utilizador; nunca como despesa comum.
    if (descriptionKind(tx.description) === 'TRANSFER_TEXT'
      && !s?.reasons.includes('RULE')
      && !TRANSFER_SAFE_CATEGORIES.has(categoryName.get(categoryId))) continue;
    const groupKey = groupKey0 || 'SEM_ENTIDADE';
    items.push({
      transaction_id: tx.id, category_id: categoryId,
      category_name: categoryName.get(categoryId) || null,
      person_id: null, tag_ids: [], keyword: s?.keyword || null,
      reasons: source === 'ML' ? ['ML_LOCAL'] : (s?.reasons || []),
      confidence, source, group_key: groupKey,
      amount_cents: tx.amount, sign: tx.amount < 0 ? 'NEG' : 'POS', kind: classifyKind(tx).kind
    });
  }
  return items;
}

function batchPreview(items) {
  const groups = new Map();
  for (const item of items) {
    const key = `${item.group_key}|${item.category_id}|${item.source}|${item.sign}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key, group_key: item.group_key, category_id: item.category_id,
        category_name: item.category_name, source: item.source,
        sign: item.sign, count: 0, total_cents: 0, min_confidence: item.confidence
      });
    }
    const g = groups.get(key);
    g.count += 1;
    g.total_cents += Math.abs(item.amount_cents);
    g.min_confidence = Math.min(g.min_confidence, item.confidence);
  }
  const list = [...groups.values()]
    .sort((a, b) => b.count - a.count || b.total_cents - a.total_cents);
  return {
    groups: list,
    total_groups: list.length,
    total_movements: items.length,
    impact_cents: items.reduce((sum, i) => sum + Math.abs(i.amount_cents), 0),
    min_confidence: BATCH_MIN_CONFIDENCE
  };
}

export function batchReview(payload = {}) {
  const db = getDatabase();
  const excluded = new Set(Array.isArray(payload.exclude_keys)
    ? payload.exclude_keys.map(String).slice(0, 5000) : []);
  const items = collectBatchCandidates(db)
    .filter((i) => !excluded.has(`${i.group_key}|${i.category_id}|${i.source}|${i.sign}`));
  const preview = batchPreview(items);
  if (payload.confirm !== true) {
    return { status: 'NEEDS_CONFIRMATION', applied: 0, ...preview };
  }
  // Atómico: applyOrganizationSuggestions corre em transação; se algo
  // falhar, nada fica aplicado e o erro diz isso (sem parcial silencioso).
  let applied;
  try {
    applied = items.length
      ? applyOrganizationSuggestions({ items, learn: false }, { auto: true })
      : { applied: 0, batch_id: null, learned_rules: 0 };
  } catch (error) {
    throw createHttpError(error.status || 400,
      `Lote não aplicado (nada foi alterado): ${error.message}`);
  }
  let runId = null;
  if (applied.batch_id) {
    const run = db.prepare(`INSERT INTO automation_runs
      (trigger_source, mode, status, summary_json, total_affected, exceptions_count, audit_log_id)
      VALUES ('MANUAL_RUN', 'BALANCED', 'APPLIED', ?, ?, 0, ?)`)
      .run(JSON.stringify({ impact_cents: preview.impact_cents,
        batch_review: true, min_confidence: BATCH_MIN_CONFIDENCE, excluded_groups: excluded.size }),
        applied.applied, applied.batch_id);
    runId = Number(run.lastInsertRowid);
  }
  return {
    status: 'APPLIED', ...applied, run_id: runId, ...preview,
    remaining_uncategorized: db.prepare(
      'SELECT COUNT(*) AS n FROM transactions WHERE category_id IS NULL').get().n
  };
}


// Backlog em lote: UM pedido transacional (antes: 1 pedido/grupo batia no
// rate limit próprio, HTTP 429, com falhas parciais). Tudo ou nada; erro
// resumido com o grupo que falhou, sem lista de dezenas de erros.
export function groupsBulk(payload = {}) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (!items.length || items.length > 1000) {
    throw createHttpError(400, 'Lote inválido: indica entre 1 e 1000 grupos.');
  }
  const db = getDatabase();
  return db.transaction(() => {
    let appliedGroups = 0;
    let appliedMovements = 0;
    const batchIds = [];
    for (const item of items) {
      const entityKey = normalizeText(item?.entity_key || '');
      try {
        if (!entityKey || entityKey.startsWith('OPACO:') || entityKey.startsWith('OUTROS')) {
          throw createHttpError(400, 'Grupo opaco genérico não aceita decisão em lote.');
        }
        const result = classifyUncategorizedGroup({
          entity_key: entityKey,
          category_id: item.category_id,
          expected_count: item.expected_count,
          create_rule: item.create_rule === true
        });
        if (item.create_entity === true && !isChannelKey(entityKey)) {
          const name = entityKey.toLowerCase().split(' ').filter(Boolean)
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
          db.prepare(`INSERT OR IGNORE INTO people (name, type) VALUES (?, 'ENTITY')`)
            .run(name);
        }
        appliedGroups += 1;
        appliedMovements += result.applied ?? item.expected_count ?? 0;
        if (result.batch_id) batchIds.push(result.batch_id);
      } catch (error) {
        throw createHttpError(error.status || 400,
          `Lote não aplicado (nada foi alterado): grupo "${entityKey || '?'}": ${error.message}`);
      }
    }
    return {
      applied_groups: appliedGroups,
      applied_movements: appliedMovements,
      batch_ids: batchIds,
      remaining_uncategorized: db.prepare(
        'SELECT COUNT(*) AS n FROM transactions WHERE category_id IS NULL').get().n
    };
  })();
}

// Decisão única por grupo: aplica, bloqueia e aprende sem duplicar regras.
export function groupDecision(payload = {}) {
  const entityKey = normalizeText(payload.entity_key || payload.group_key || '');
  if (!entityKey || entityKey.startsWith('OPACO:') || entityKey.startsWith('OUTROS')) {
    throw createHttpError(400, 'Grupo opaco genérico não aceita decisão única; revê movimento a movimento.');
  }
  return classifyUncategorizedGroup({
    entity_key: entityKey,
    category_id: payload.category_id,
    expected_count: payload.expected_count,
    create_rule: payload.create_rule === true
  });
}

export function undoRun(runId, { force = false } = {}) {
  const db = getDatabase();
  const run = db.prepare('SELECT * FROM automation_runs WHERE id = ?').get(Number(runId));
  if (!run || run.status === 'UNDONE' || !run.audit_log_id) {
    throw createHttpError(400, 'Esta execução não pode ser desfeita.');
  }
  const result = undoOrganizationBatch(run.audit_log_id, { force });
  db.prepare("UPDATE automation_runs SET status = 'UNDONE', undone_at = datetime('now') WHERE id = ?")
    .run(run.id);
  return { ...result, run_id: run.id };
}

export function getAutomationMetrics() {
  const db = getDatabase();
  const totals = db.prepare(`SELECT COUNT(*) AS total,
      SUM(CASE WHEN category_id IS NULL THEN 1 ELSE 0 END) AS uncategorized,
      SUM(CASE WHEN is_locked = 1 THEN 1 ELSE 0 END) AS locked
    FROM transactions`).get();
  const paused = db.prepare(
    'SELECT COUNT(*) AS n FROM categorization_rules WHERE auto_apply_enabled = 0').get().n;
  const lastRun = db.prepare(
    'SELECT id, status, total_affected, exceptions_count, created_at FROM automation_runs ORDER BY id DESC LIMIT 1').get() || null;
  return {
    total_transactions: totals.total,
    uncategorized: totals.uncategorized || 0,
    categorized_pct: totals.total
      ? Number((((totals.total - (totals.uncategorized || 0)) / totals.total) * 100).toFixed(1))
      : null,
    locked: totals.locked || 0,
    paused_rules: paused,
    last_run: lastRun
  };
}

