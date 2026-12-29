// Categorias recomendadas: inventa nomes só como preview verificável.
// Nada é criado nem aplicado sem confirm=true; o servidor recalcula os
// movimentos no momento da confirmação (nunca confia em ids do cliente).
import { getDatabase } from '../db/database.js';
import { createHttpError, requireNonEmptyString } from '../utils/validation.js';
import { normalizeText, merchantKey } from '../utils/merchant.js';
import { matchPortugueseEntitySpec, resolveSemanticCategoryId } from './automationService.js';
import { findRecurringCandidates } from './organization/detection.js';

const CATALOG = {
  GROCERIES: ['Alimentação e Supermercado', 'Food and Groceries', 'EXPENSE', '#16A34A', 'shopping-cart'],
  RESTAURANTS: ['Restaurantes e Cafés', 'Restaurants and Cafes', 'EXPENSE', '#EA580C', 'utensils'],
  HOUSING: ['Casa e Serviços', 'Home and Utilities', 'EXPENSE', '#2563EB', 'home'],
  TELECOM: ['Telecomunicações e Subscrições', 'Telecom and Subscriptions', 'EXPENSE', '#7C3AED', 'wifi'],
  TRANSPORT: ['Transportes', 'Transport', 'EXPENSE', '#0891B2', 'car'],
  HEALTH: ['Saúde', 'Health', 'EXPENSE', '#DC2626', 'heart-pulse'],
  SHOPPING: ['Compras e Vestuário', 'Shopping and Clothing', 'EXPENSE', '#DB2777', 'shopping-bag'],
  LEISURE_TRAVEL: ['Lazer e Viagens', 'Leisure and Travel', 'EXPENSE', '#9333EA', 'palmtree'],
  EDUCATION: ['Educação e Formação', 'Education and Training', 'EXPENSE', '#4F46E5', 'graduation-cap'],
  TRAVEL: ['Viagens', 'Travel', 'EXPENSE', '#0D9488', 'plane'],
  PETS: ['Animais', 'Pets', 'EXPENSE', '#CA8A04', 'paw-print'],
  WORK_BUSINESS: ['Trabalho e Negócio', 'Work and Business', 'BOTH', '#475569', 'briefcase'],
  TAXES: ['Impostos', 'Taxes', 'EXPENSE', '#991B1B', 'landmark'],
  BANK_FEES: ['Taxas e Comissões Bancárias', 'Bank Fees and Charges', 'EXPENSE', '#64748B', 'receipt'],
  CASH_ATM: ['Levantamentos e Dinheiro', 'Cash and ATM Withdrawals', 'EXPENSE', '#65A30D', 'banknote'],
  SALARY: ['Salário e Trabalho', 'Salary and Work', 'INCOME', '#059669', 'wallet'],
  PEOPLE_TRANSFERS: ['Transferências entre Pessoas', 'Transfers Between People', 'BOTH', '#0284C7', 'users'],
  REFUNDS_SHARES: ['Reembolsos e Partilhas', 'Refunds and Shared Costs', 'BOTH', '#0F766E', 'undo-2'],
  SAVINGS_INVESTMENT: ['Poupança e Investimento', 'Savings and Investment', 'BOTH', '#15803D', 'piggy-bank'],
  CREDIT_DEBT: ['Crédito e Dívidas', 'Credit and Debt', 'EXPENSE', '#B45309', 'credit-card'],
  OTHER_INCOME: ['Outros Rendimentos', 'Other Income', 'INCOME', '#16A34A', 'coins'],
  SUBSCRIPTIONS: ['Subscrições Digitais', 'Digital Subscriptions', 'EXPENSE', '#7C3AED', 'repeat'],
  RECURRING_SERVICES: ['Serviços Recorrentes', 'Recurring Services', 'EXPENSE', '#2563EB', 'calendar-sync']
};

function ensureDismissals(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS category_recommendation_dismissals (
    semantic_key TEXT PRIMARY KEY,
    created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
}

function tokens(value) {
  return new Set(normalizeText(value).split(' ').filter((x) => x.length > 2 && x !== 'AND'));
}

function similarity(a, b) {
  const left = tokens(a); const right = tokens(b);
  if (!left.size || !right.size) return 0;
  const common = [...left].filter((x) => right.has(x)).length;
  const containment = common / Math.min(left.size, right.size);
  const jaccard = common / new Set([...left, ...right]).size;
  return Math.round(Math.max(containment * 0.85, jaccard) * 100) / 100;
}

function similarCategories(catalog, categories) {
  return categories.map((category) => ({
    id: category.id, name: category.name, type: category.type,
    score: Math.max(similarity(catalog[0], category.name), similarity(catalog[1], category.name))
  })).filter((x) => x.score >= 0.34
    && (x.type === 'BOTH' || catalog[2] === 'BOTH' || x.type === catalog[2]))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 3);
}

function classify(tx, recurringKeys) {
  const text = normalizeText(tx.description);
  const key = merchantKey(tx.description);
  if (tx.amount < 0 && recurringKeys.has(key)
    && /(SPOTIFY|NETFLIX|YOUTUBE|APPLE|GOOGLE|MICROSOFT|AMAZON PRIME|HBO|DISNEY|STREAMING)/.test(text)) {
    return { semanticKey: 'SUBSCRIPTIONS', confidence: 82, reason: 'RECURRING_SUBSCRIPTION' };
  }
  if (tx.amount < 0 && recurringKeys.has(key) && /(DEBITO DIRETO|DD |COBRANCA)/.test(text)) {
    return { semanticKey: 'RECURRING_SERVICES', confidence: 70, reason: 'RECURRING_SERVICE' };
  }
  if (tx.amount > 0 && /(VENCIMENTO|SALARIO|ORDENADO)/.test(text)) {
    return { semanticKey: 'SALARY', confidence: 92, reason: 'SALARY_PATTERN' };
  }
  if (tx.amount > 0 && /(PENSAO|SUBSIDIO|DIVIDENDO|JUROS|RENDIMENTO)/.test(text)) {
    return { semanticKey: 'OTHER_INCOME', confidence: 88, reason: 'INCOME_PATTERN' };
  }
  if (/(REEMBOLSO|ANULACAO|ESTORNO|DEVOLUCAO)/.test(text)) {
    return { semanticKey: 'REFUNDS_SHARES', confidence: 90, reason: 'REFUND_PATTERN' };
  }
  if (/(LEVANTAMENTO|LEV ATM|ATM )/.test(text)) {
    return { semanticKey: 'CASH_ATM', confidence: 92, reason: 'ATM_PATTERN' };
  }
  if (tx.person_id && /(TRF|TRANSFERENCIA|MBWAY|MB WAY)/.test(text)) {
    return { semanticKey: 'PEOPLE_TRANSFERS', confidence: 82, reason: 'PERSON_TRANSFER' };
  }
  const spec = tx.amount < 0 ? matchPortugueseEntitySpec(tx.description) : null;
  return spec ? { ...spec, reason: 'KNOWN_ENTITY' } : null;
}

function collect() {
  const db = getDatabase();
  ensureDismissals(db);
  const dismissed = new Set(db.prepare(
    'SELECT semantic_key FROM category_recommendation_dismissals').all().map((r) => r.semantic_key));
  const categories = db.prepare('SELECT * FROM categories ORDER BY name').all();
  const transactions = db.prepare(`SELECT t.*, p.name AS person_name
    FROM transactions t LEFT JOIN people p ON p.id = t.person_id
    WHERE t.category_id IS NULL AND t.is_locked = 0
      AND t.type NOT IN ('TRANSFER', 'DEBT_SETTLEMENT') ORDER BY t.date, t.id`).all();
  const recurring = findRecurringCandidates(db, db.prepare('SELECT * FROM transactions').all());
  const recurringKeys = new Set(recurring.map((r) => r.keyword));
  const groups = new Map();
  for (const tx of transactions) {
    const hit = classify(tx, recurringKeys);
    if (!hit || !CATALOG[hit.semanticKey] || dismissed.has(hit.semanticKey)) continue;
    // Se já existe categoria semanticamente resolvível, não é recomendação
    // de categoria nova: o motor/exceções tratam dela.
    if (resolveSemanticCategoryId(hit.semanticKey, categories)) continue;
    if (!groups.has(hit.semanticKey)) {
      groups.set(hit.semanticKey, {
        semantic_key: hit.semanticKey, transactions: [], reasons: new Set(),
        entities: new Map(), recurring_count: 0, person_count: 0, confidence: 0
      });
    }
    const group = groups.get(hit.semanticKey);
    group.transactions.push(tx);
    group.reasons.add(hit.reason);
    group.confidence = Math.max(group.confidence, hit.confidence);
    const entity = merchantKey(tx.description) || tx.person_name || '—';
    group.entities.set(entity, (group.entities.get(entity) || 0) + 1);
    if (recurringKeys.has(merchantKey(tx.description))) group.recurring_count += 1;
    if (tx.person_id) group.person_count += 1;
  }
  return { db, categories, groups };
}

function view(group, categories) {
  const catalog = CATALOG[group.semantic_key];
  const impact = group.transactions.reduce((sum, tx) => sum + Math.abs(tx.amount), 0);
  const net = group.transactions.reduce((sum, tx) => sum + tx.amount, 0);
  return {
    semantic_key: group.semantic_key,
    suggested_name_pt: catalog[0], suggested_name_en: catalog[1],
    type: catalog[2], color: catalog[3], icon: catalog[4],
    reason_codes: [...group.reasons],
    confidence: group.confidence,
    transaction_count: group.transactions.length,
    impact_cents: impact, net_cents: net,
    entity_count: group.entities.size,
    top_entities: [...group.entities.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([name, count]) => ({ name, count })),
    recurring_count: group.recurring_count,
    person_count: group.person_count,
    similar_categories: similarCategories(catalog, categories),
    requires_confirmation: true
  };
}

export function getCategoryRecommendations() {
  const { categories, groups } = collect();
  const recommendations = [...groups.values()].map((g) => view(g, categories))
    .sort((a, b) => b.transaction_count - a.transaction_count || b.impact_cents - a.impact_cents);
  return {
    recommendations, total: recommendations.length,
    scope: 'uncategorized_unlocked_all_years',
    note: 'Preview apenas: nenhuma categoria é criada ou aplicada sem confirmação.'
  };
}

export function dismissCategoryRecommendation(payload = {}) {
  if (payload.confirm !== true) throw createHttpError(400, 'Confirma que queres rejeitar esta recomendação.');
  const key = requireNonEmptyString(payload.semantic_key, 'semantic_key');
  if (!CATALOG[key]) throw createHttpError(400, 'Recomendação inválida.');
  const db = getDatabase(); ensureDismissals(db);
  db.prepare('INSERT OR IGNORE INTO category_recommendation_dismissals (semantic_key) VALUES (?)').run(key);
  return { dismissed: true, semantic_key: key };
}

export function confirmCategoryRecommendation(payload = {}) {
  if (payload.confirm !== true) {
    throw createHttpError(400, 'Confirma a categoria recomendada antes de criar ou aplicar.');
  }
  const key = requireNonEmptyString(payload.semantic_key, 'semantic_key');
  if (!CATALOG[key]) throw createHttpError(400, 'Recomendação inválida.');
  const { db, categories, groups } = collect();
  const group = groups.get(key);
  if (!group) throw createHttpError(409, 'A recomendação mudou ou já foi tratada. Atualiza a lista.');
  if (payload.expected_count !== undefined
    && Number(payload.expected_count) !== group.transactions.length) {
    throw createHttpError(409, 'Os movimentos mudaram entretanto. Revê o preview outra vez.');
  }
  const catalog = CATALOG[key];
  const similar = similarCategories(catalog, categories);
  let category = null; let created = false;
  if (payload.existing_category_id) {
    category = categories.find((c) => c.id === Number(payload.existing_category_id));
    if (!category || !similar.some((c) => c.id === category.id)) {
      throw createHttpError(400, 'Escolhe uma categoria semelhante do preview ou cria a recomendada.');
    }
  } else {
    const name = requireNonEmptyString(payload.name || catalog[0], 'name');
    if (name.length > 80) throw createHttpError(400, 'Nome da categoria demasiado longo.');
    const duplicate = categories.find((c) => normalizeText(c.name) === normalizeText(name));
    if (duplicate) throw createHttpError(409, 'Já existe uma categoria semelhante com esse nome.');
    category = { name, type: catalog[2], color: catalog[3], icon: catalog[4] };
    created = true;
  }
  const apply = payload.apply_transactions === true;
  const targets = apply ? group.transactions.filter((tx) => category.type === 'BOTH'
    || (category.type === 'EXPENSE' && tx.amount < 0)
    || (category.type === 'INCOME' && tx.amount > 0)) : [];
  return db.transaction(() => {
    if (created) {
      const result = db.prepare('INSERT INTO categories (name, type, color, icon) VALUES (?, ?, ?, ?)')
        .run(category.name, category.type, category.color, category.icon);
      category = db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(result.lastInsertRowid));
    }
    const snapshot = targets.map((tx) => ({
      id: tx.id, category_id: tx.category_id, classification_source: tx.classification_source,
      confidence: tx.confidence, review_status: tx.review_status,
      classification_reason: tx.classification_reason
    }));
    const update = db.prepare(`UPDATE transactions SET category_id = ?,
      classification_source = 'manual', confidence = 100, review_status = 'reviewed',
      classification_reason = 'CATEGORY_RECOMMENDATION_CONFIRMED', updated_at = datetime('now')
      WHERE id = ? AND category_id IS NULL AND is_locked = 0`);
    let applied = 0;
    for (const tx of targets) applied += update.run(category.id, tx.id).changes;
    const audit = db.prepare(`INSERT INTO audit_log (action, entity, entity_id, details)
      VALUES ('CATEGORY_RECOMMENDATION_APPLY', 'category', ?, ?)`)
      .run(category.id, JSON.stringify({
        semantic_key: key, category, created_category: created,
        snapshot, applied_count: applied
      }));
    return {
      category, created_category: created, applied_count: applied,
      skipped_count: group.transactions.length - applied,
      batch_id: Number(audit.lastInsertRowid)
    };
  })();
}
