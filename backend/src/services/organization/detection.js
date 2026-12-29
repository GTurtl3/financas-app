// Imports
import { normalizeText, merchantKey, extractPaymentMethod, isChannelKey } from '../../utils/merchant.js';

// Deteção de duplicados e recorrentes (extraído de organizationService,
// ADR 006): funções puras sobre movimentos já carregados, sem HTTP/UI.
const SUBSCRIPTION_KEYWORDS = ['SPOTIFY', 'NETFLIX', 'YOUTUBE', 'APPLE', 'GOOGLE', 'MICROSOFT', 'AMAZON PRIME', 'HBO', 'DISNEY', 'NOS', 'MEO', 'VODAFONE'];

export function ensureReviewTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS duplicate_dismissals (
      transaction_a_id INTEGER NOT NULL, transaction_b_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (transaction_a_id, transaction_b_id),
      CHECK (transaction_a_id < transaction_b_id));
    CREATE TABLE IF NOT EXISTS recurring_dismissals (
      keyword TEXT PRIMARY KEY,
      created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
}

export function pairKey(a, b) { return a < b ? `${a}:${b}` : `${b}:${a}`; }

export function duplicateView(tx) {
  return {
    id: tx.id, date: tx.date, amount: tx.amount, description: tx.description,
    account_id: tx.account_id, account_name: tx.account_name || null,
    category_name: tx.category_name || null, person_name: tx.person_name || null,
    type: tx.type, source: tx.source || null, notes: tx.notes || null
  };
}

// Pagamentos repetidos do mesmo comerciante/valor (ex.: viagens Tmp €1,40)
// são rotina, não duplicados: datas diferentes só contam com hash igual, e
// no mesmo dia exige-se descrição normalizada exata. Alta confiança (>=0,95,
// elegível para lote) só mesmo dia + descrição exata fora de rotina, ou hash.
export const ROUTINE_MIN_OCCURRENCES = 4;

function duplicateConfidence({ days, exact, sameHash, routine }) {
  if (sameHash) return 0.99;
  if (days === 0 && exact) return routine ? 0.85 : 0.98;
  if (days === 0) return 0.9;
  return exact ? 0.85 : 0.8;
}

export function isFalseDuplicatePair({ days, exact, sameHash, routine }) {
  if (!routine || sameHash) return false;
  return days > 0 || !exact;
}

export function findDuplicates(transactions, dismissed = new Set()) {
  const groups = new Map();
  for (const tx of transactions) {
    // merchant_key vem pré-calculado do motor de sugestões (buildHistory);
    // sem ele (chamadores diretos) calcula-se como antes.
    const merchant = tx.merchant_key ?? merchantKey(tx.description);
    if (!merchant) continue;
    const key = `${tx.account_id}:${tx.amount}:${merchant}`;
    const groupKey = `${tx.amount < 0 ? '-' : '+'}:${key}`;
    if (!groups.has(groupKey)) groups.set(groupKey, []);
    groups.get(groupKey).push(tx);
  }
  const candidates = [];
  for (const group of groups.values()) {
    const routine = group.length >= ROUTINE_MIN_OCCURRENCES;
    const sorted = [...group].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        const days = Math.abs((Date.parse(sorted[j].date) - Date.parse(sorted[i].date)) / 86400000);
        if (days > 3) break;
        if (dismissed.has(pairKey(sorted[i].id, sorted[j].id))) continue;
        const exact = normalizeText(sorted[i].description) === normalizeText(sorted[j].description);
        const sameHash = Boolean(sorted[i].external_hash) && sorted[i].external_hash === sorted[j].external_hash;
        if (isFalseDuplicatePair({ days, exact, sameHash, routine })) continue;
        candidates.push({
          transaction_ids: [sorted[i].id, sorted[j].id], amount: sorted[i].amount,
          dates: [sorted[i].date, sorted[j].date], description: sorted[i].description,
          days_apart: days, exact_description: exact,
          transactions: [duplicateView(sorted[i]), duplicateView(sorted[j])],
          confidence: duplicateConfidence({ days, exact, sameHash, routine })
        });
      }
    }
  }
  // Pares únicos: cada movimento aparece no máximo num par (sem combinatória).
  candidates.sort((a, b) => b.confidence - a.confidence || a.days_apart - b.days_apart);
  const used = new Set();
  const duplicates = [];
  for (const candidate of candidates) {
    if (candidate.transaction_ids.some((id) => used.has(id))) continue;
    candidate.transaction_ids.forEach((id) => used.add(id));
    duplicates.push(candidate);
    if (duplicates.length >= 50) break;
  }
  return duplicates;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// Luz/água/gás: o valor muda, a cadência não. Só débito direto de um
// comerciante identificado (canal sozinho não), 4+ cobranças abaixo de
// 500 € e entre metade e o dobro do valor típico.
function isVariableBill({ key, sorted, amounts, typical, periodicity, regularity }) {
  return typical < 0 && sorted.length >= 4 && regularity >= 0.8
    && (periodicity === 'MONTHLY' || periodicity === 'QUARTERLY')
    && !isChannelKey(key)
    && sorted.every((t) => extractPaymentMethod(t.description) === 'direct_debit')
    && amounts.every((a) => a < 0 && -a < 50000 && a / typical >= 0.5 && a / typical <= 2);
}

function periodicityFor(days) {
  if (days >= 5 && days <= 9) return 'WEEKLY';
  if (days >= 25 && days <= 35) return 'MONTHLY';
  if (days >= 80 && days <= 100) return 'QUARTERLY';
  if (days >= 330 && days <= 400) return 'YEARLY';
  return null;
}

export function findRecurringCandidates(db, transactions) {
  ensureReviewTables(db);
  const dismissed = new Set(db.prepare('SELECT keyword FROM recurring_dismissals').all().map((r) => r.keyword));
  const existing = db.prepare('SELECT name, match_keywords FROM recurring_payments WHERE is_active = 1').all()
    .map((r) => normalizeText(`${r.name} ${r.match_keywords || ''}`));
  const groups = new Map();
  for (const tx of transactions.filter((t) => t.amount !== 0)) {
    const key = tx.merchant_key ?? merchantKey(tx.description);
    if (!key) continue;
    const groupKey = `${tx.amount < 0 ? '-' : '+'}:${key}`;
    if (!groups.has(groupKey)) groups.set(groupKey, []);
    groups.get(groupKey).push(tx);
  }
  const candidates = [];
  for (const [groupKey, group] of groups) {
    const key = groupKey.slice(2);
    if (group.length < 3 || dismissed.has(key) || existing.some((e) => e.includes(key))) continue;
    const sorted = [...group].sort((a, b) => a.date.localeCompare(b.date));
    const intervals = [];
    for (let i = 1; i < sorted.length; i += 1) intervals.push((Date.parse(sorted[i].date) - Date.parse(sorted[i - 1].date)) / 86400000);
    const periodicity = periodicityFor(median(intervals));
    if (!periodicity) continue;
    const amounts = sorted.map((t) => t.amount);
    const typical = median(amounts);
    const stable = amounts.filter((a) => Math.abs(a - typical) <= Math.max(100, Math.abs(typical) * 0.2)).length;
    const cadenceDays = median(intervals);
    const regular = intervals.filter((d) => Math.abs(d - cadenceDays) <= Math.max(3, cadenceDays * 0.2)).length;
    const regularity = intervals.length ? regular / intervals.length : 0;
    if (regularity < 0.5) continue;
    const variable = stable / amounts.length < 0.66;
    if (variable && !isVariableBill({ key, sorted, amounts, typical, periodicity, regularity })) continue;
    const nextDate = new Date(Date.parse(sorted.at(-1).date) + cadenceDays * 86400000)
      .toISOString().slice(0, 10);
    const categoryCounts = new Map();
    for (const t of sorted) if (t.category_id) categoryCounts.set(t.category_id, (categoryCounts.get(t.category_id) || 0) + 1);
    const majorityCategory = [...categoryCounts.entries()].sort((a, b) => b[1] - a[1])[0];
    candidates.push({
      keyword: key, description: sorted.at(-1).description, count: group.length,
      amount: typical, amount_min: Math.min(...amounts), amount_max: Math.max(...amounts),
      periodicity, cadence_days: Math.round(cadenceDays), regularity: Math.round(regularity * 100) / 100,
      next_date: nextDate, direction: group[0].amount < 0 ? 'EXPENSE' : 'INCOME',
      last_date: sorted.at(-1).date,
      account_id: sorted.at(-1).account_id, category_id: majorityCategory?.[0] ?? sorted.at(-1).category_id,
      person_id: sorted.at(-1).person_id,
      transactions: sorted.slice(-12).reverse().map(duplicateView),
      is_subscription: SUBSCRIPTION_KEYWORDS.some((k) => key.includes(k)),
      variable_amount: variable,
      // Montante variável: confiança fixa e mais baixa, decide o utilizador.
      confidence: variable ? 0.7
        : Math.round(Math.min(0.95, 0.6 + group.length * 0.05 + (stable / amounts.length) * 0.2) * 100) / 100
    });
  }
  return candidates.sort((a, b) => b.confidence - a.confidence).slice(0, 50);
}

// Índice por token/acrónimo/prefixo + cache por comerciante: sem O(tx × pessoas).
