// Imports
import * as planningRepo from '../repositories/planningRepository.js';
import * as accountRepo from '../repositories/accountRepository.js';
import * as categoryRepo from '../repositories/categoryRepository.js';
import * as personRepo from '../repositories/personRepository.js';
import * as tagRepo from '../repositories/tagRepository.js';
import * as transactionRepo from '../repositories/transactionRepository.js';
import {
  createHttpError,
  optionalId,
  optionalString,
  requireEnum,
  requireInteger,
  requireIntegerInRange,
  requireNonEmptyString,
  requirePlainObject,
  requirePositiveInteger,
  requireValidDate
} from '../utils/validation.js';
import { BASE_CURRENCY, multiCurrencyWarning, normalizeCurrency } from '../utils/currency.js';

// Variables
const PERIODICITIES = ['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY'];
const BILL_STATUSES = ['PENDING', 'PAID', 'CANCELLED'];

// Helper Methods — datas (puro, testável)
export function addPeriod(dateStr, periodicity, intervalCount = 1) {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (periodicity === 'WEEKLY') {
    const dt = new Date(Date.UTC(y, m - 1, d + 7 * intervalCount));
    return dt.toISOString().slice(0, 10);
  }
  const months = { MONTHLY: 1, QUARTERLY: 3, YEARLY: 12 }[periodicity] * intervalCount;
  const totalMonths = (y * 12 + (m - 1)) + months;
  const ny = Math.floor(totalMonths / 12);
  if (ny > 9999) return '9999-12-31';
  const nm = (totalMonths % 12) + 1;
  const lastDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  const nd = Math.min(d, lastDay);
  return `${ny}-${String(nm).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
}

export function expandOccurrences(recurring, fromDate, toDate) {
  const occurrences = [];
  // Âncora na data inicial: 31 jan -> 28 fev -> 31 mar (sem deriva para 28).
  const anchor = recurring.next_due_date;
  const interval = Math.min(Math.max(1, recurring.interval_count || 1), 52);
  let guard = 0;
  let date = anchor;
  while (date <= toDate && guard < 200) {
    if (date >= fromDate || occurrences.length === 0) {
      occurrences.push({
        kind: 'recurring',
        recurring_id: recurring.id,
        name: recurring.name,
        amount: recurring.amount,
        due_date: date,
        account_id: recurring.account_id,
        account_name: recurring.account_name || null,
        currency: normalizeCurrency(recurring.account_currency),
        category_name: recurring.category_name || null,
        tag_name: recurring.tag_name || null,
        person_name: recurring.person_name || null
      });
    }
    guard += 1;
    date = addPeriod(anchor, recurring.periodicity, interval * guard);
  }
  return occurrences.filter((o) => o.due_date <= toDate);
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function parseOptionalId(raw, field) {
  return optionalId(raw, field);
}

function assertRelations({ account_id, category_id, tag_id, person_id }) {
  if (account_id && !accountRepo.findById(account_id)) {
    throw createHttpError(400, 'A conta indicada não existe.');
  }
  if (category_id && !categoryRepo.findById(category_id)) {
    throw createHttpError(400, 'A categoria indicada não existe.');
  }
  if (tag_id && !tagRepo.findById(tag_id)) {
    throw createHttpError(400, 'A tag indicada não existe.');
  }
  if (person_id && !personRepo.findById(person_id)) {
    throw createHttpError(400, 'O perfil indicado não existe.');
  }
}

function validateRecurring(payload, existing = {}) {
  requirePlainObject(payload);
  const data = {
    name: payload.name !== undefined ? requireNonEmptyString(payload.name, 'name') : existing.name,
    amount: payload.amount !== undefined ? requireInteger(Number(payload.amount), 'amount') : existing.amount,
    periodicity: payload.periodicity !== undefined
      ? requireEnum(payload.periodicity, PERIODICITIES, 'periodicity')
      : (existing.periodicity || 'MONTHLY'),
    interval_count: payload.interval_count !== undefined
      ? requireIntegerInRange(Number(payload.interval_count), 'interval_count', 1, 52)
      : (existing.interval_count || 1),
    next_due_date: payload.next_due_date !== undefined
      ? requireValidDate(payload.next_due_date, 'next_due_date')
      : existing.next_due_date,
    account_id: payload.account_id !== undefined ? parseOptionalId(payload.account_id, 'account_id') : (existing.account_id ?? null),
    category_id: payload.category_id !== undefined ? parseOptionalId(payload.category_id, 'category_id') : (existing.category_id ?? null),
    tag_id: payload.tag_id !== undefined ? parseOptionalId(payload.tag_id, 'tag_id') : (existing.tag_id ?? null),
    person_id: payload.person_id !== undefined ? parseOptionalId(payload.person_id, 'person_id') : (existing.person_id ?? null),
    match_keywords: payload.match_keywords !== undefined
      ? optionalString(payload.match_keywords, 'match_keywords', { maxLength: 500 })
      : (existing.match_keywords ?? null),
    is_active: payload.is_active !== undefined ? (payload.is_active ? 1 : 0) : (existing.is_active ?? 1)
  };
  if (!data.name || data.amount === undefined || data.amount === 0 || !data.next_due_date) {
    throw createHttpError(400, 'Nome, valor (diferente de zero) e próxima data são obrigatórios.');
  }
  assertRelations(data);
  return data;
}

function validateBill(payload, existing = {}) {
  requirePlainObject(payload);
  const data = {
    name: payload.name !== undefined ? requireNonEmptyString(payload.name, 'name') : existing.name,
    amount: payload.amount !== undefined ? requireInteger(Number(payload.amount), 'amount') : existing.amount,
    due_date: payload.due_date !== undefined ? requireValidDate(payload.due_date, 'due_date') : existing.due_date,
    status: payload.status !== undefined
      ? requireEnum(payload.status, BILL_STATUSES, 'status')
      : (existing.status || 'PENDING'),
    account_id: payload.account_id !== undefined ? parseOptionalId(payload.account_id, 'account_id') : (existing.account_id ?? null),
    category_id: payload.category_id !== undefined ? parseOptionalId(payload.category_id, 'category_id') : (existing.category_id ?? null),
    tag_id: payload.tag_id !== undefined ? parseOptionalId(payload.tag_id, 'tag_id') : (existing.tag_id ?? null),
    person_id: payload.person_id !== undefined ? parseOptionalId(payload.person_id, 'person_id') : (existing.person_id ?? null),
    recurring_id: payload.recurring_id !== undefined ? parseOptionalId(payload.recurring_id, 'recurring_id') : (existing.recurring_id ?? null),
    notes: payload.notes !== undefined ? optionalString(payload.notes, 'notes') : (existing.notes ?? null)
  };
  if (!data.name || data.amount === undefined || data.amount === 0 || !data.due_date) {
    throw createHttpError(400, 'Nome, valor (diferente de zero) e prazo são obrigatórios.');
  }
  assertRelations(data);
  if (data.recurring_id && !planningRepo.findRecurringById(data.recurring_id)) {
    throw createHttpError(400, 'O pagamento recorrente indicado não existe.');
  }
  return data;
}

function withEffectiveStatus(bill) {
  const today = todayStr();
  return {
    ...bill,
    effective_status: bill.status === 'PENDING' && bill.due_date < today ? 'OVERDUE' : bill.status
  };
}

// Main Logic — CRUD
export function listRecurring() {
  return planningRepo.findAllRecurring();
}

export function createRecurring(payload) {
  return planningRepo.createRecurring(validateRecurring(payload));
}

export function updateRecurring(id, payload) {
  const existing = planningRepo.findRecurringById(id);
  if (!existing) throw createHttpError(404, 'Pagamento recorrente não encontrado.');
  return planningRepo.updateRecurring(id, validateRecurring(payload, existing));
}

export function deleteRecurring(id) {
  if (!planningRepo.findRecurringById(id)) {
    throw createHttpError(404, 'Pagamento recorrente não encontrado.');
  }
  planningRepo.removeRecurring(id);
}

export function listBills() {
  return planningRepo.findAllBills().map(withEffectiveStatus);
}

export function createBill(payload) {
  return withEffectiveStatus(planningRepo.createBill(validateBill(payload)));
}

export function updateBill(id, payload) {
  const existing = planningRepo.findBillById(id);
  if (!existing) throw createHttpError(404, 'Fatura não encontrada.');
  return withEffectiveStatus(planningRepo.updateBill(id, validateBill(payload, existing)));
}

export function deleteBill(id) {
  if (!planningRepo.findBillById(id)) throw createHttpError(404, 'Fatura não encontrada.');
  planningRepo.removeBill(id);
}

// Gerar fatura a partir da próxima ocorrência de um recorrente
export function generateBillFromRecurring(recurringId) {
  const recurring = planningRepo.findRecurringById(recurringId);
  if (!recurring) throw createHttpError(404, 'Pagamento recorrente não encontrado.');
  if (!recurring.is_active) throw createHttpError(400, 'Este pagamento recorrente está inativo.');
  // Qualquer estado conta: regenerar após PAID/CANCELLED duplicava a fatura.
  const existing = planningRepo.findAllBills().some(
    (b) => b.recurring_id === recurringId && b.due_date === recurring.next_due_date
  );
  if (existing) {
    throw createHttpError(409, 'Já existe uma fatura para esta ocorrência.');
  }
  return createBill({
    name: recurring.name,
    amount: recurring.amount,
    due_date: recurring.next_due_date,
    account_id: recurring.account_id,
    category_id: recurring.category_id,
    tag_id: recurring.tag_id,
    person_id: recurring.person_id,
    recurring_id: recurring.id
  });
}

// Previsão de tesouraria: ocorrências + faturas pendentes, saldo projetado
export function forecast(days = 90) {
  const horizon = [30, 60, 90, 180].includes(Number(days)) ? Number(days) : 90;
  const today = todayStr();
  const toDate = addDays(today, horizon);

  const bills = planningRepo.findAllBills().filter((b) => b.status === 'PENDING');
  const billEvents = bills
    .filter((b) => b.due_date <= toDate)
    .map((b) => ({
      kind: 'bill',
      bill_id: b.id,
      recurring_id: b.recurring_id,
      name: b.name,
      amount: b.amount,
      due_date: b.due_date,
      account_name: b.account_name || null,
      currency: normalizeCurrency(b.account_currency),
      category_name: b.category_name || null,
      tag_name: b.tag_name || null,
      person_name: b.person_name || null,
      overdue: b.due_date < today
    }));

  const covered = new Set(
    billEvents.filter((e) => e.recurring_id).map((e) => `${e.recurring_id}:${e.due_date}`)
  );

  const recurringEvents = planningRepo.findAllRecurring()
    .filter((r) => r.is_active)
    .flatMap((r) => expandOccurrences(r, today, toDate))
    .filter((e) => !covered.has(`${e.recurring_id}:${e.due_date}`))
    .map((e) => ({ ...e, overdue: e.due_date < today }));

  const events = [...billEvents, ...recurringEvents]
    .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.amount - b.amount);

  const balancesByCurrency = planningRepo.currentBalancesByCurrency();
  let balance = balancesByCurrency[BASE_CURRENCY] || 0;
  const startBalance = balance;
  let minBalance = balance;
  let minDate = today;
  for (const event of events) {
    // Saldo projetado é EUR: eventos de contas noutra moeda ficam listados
    // mas não somam como se fossem EUR.
    if (normalizeCurrency(event.currency) === BASE_CURRENCY) balance += event.amount;
    event.projected_balance = balance;
    if (balance < minBalance) {
      minBalance = balance;
      minDate = event.due_date;
    }
  }

  const alerts = events
    .filter((e) => e.overdue || e.due_date <= addDays(today, 7))
    .map((e) => ({
      type: e.overdue ? 'OVERDUE' : 'DUE_SOON',
      kind: e.kind,
      bill_id: e.bill_id ?? null,
      recurring_id: e.recurring_id ?? null,
      name: e.name,
      amount: e.amount,
      due_date: e.due_date
    }));
  if (minBalance < 0) {
    alerts.push({ type: 'NEGATIVE_BALANCE', name: 'Saldo previsto negativo', amount: minBalance, due_date: minDate });
  }

  return {
    days: horizon,
    from: today,
    to: toDate,
    start_balance: startBalance,
    start_balance_by_currency: balancesByCurrency,
    currency: BASE_CURRENCY,
    multi_currency_warning: multiCurrencyWarning(balancesByCurrency),
    end_balance: balance,
    min_balance: minBalance,
    min_balance_date: minDate,
    events,
    alerts
  };
}

// Reconciliação: sugerir matches, confirmar manualmente
function normalizeText(value) {
  return String(value || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase();
}

function scoreMatch(expected, tx) {
  if (Math.sign(expected.amount) !== Math.sign(tx.amount)) return null;
  const amountDiff = Math.abs(Math.abs(expected.amount) - Math.abs(tx.amount));
  const tolerance = Math.max(1, Math.round(Math.abs(expected.amount) * 0.01));
  if (amountDiff > tolerance) return null;

  const dayDiff = Math.abs(
    (Date.parse(tx.date) - Date.parse(expected.due_date)) / 86400000
  );
  if (dayDiff > 5) return null;

  let score = amountDiff === 0 ? 50 : 35;
  score += Math.max(0, 20 - dayDiff * 4);
  const haystack = normalizeText(tx.description);
  const keywords = [expected.name, ...(expected.match_keywords || '').split(',')]
    .map((k) => normalizeText(k).trim())
    .filter((k) => k.length >= 3);
  if (keywords.some((k) => haystack.includes(k))) score += 30;
  return { score, dayDiff, amountDiff };
}

export function reconcileSuggestions() {
  const today = todayStr();
  const candidates = planningRepo.findReconcileCandidates(addDays(today, -30), addDays(today, 10));

  const expectedItems = [
    ...planningRepo.findAllBills()
      .filter((b) => b.status === 'PENDING')
      .map((b) => ({ kind: 'bill', id: b.id, name: b.name, amount: b.amount, due_date: b.due_date, match_keywords: null })),
    ...planningRepo.findAllRecurring()
      .filter((r) => r.is_active)
      .map((r) => ({ kind: 'recurring', id: r.id, name: r.name, amount: r.amount, due_date: r.next_due_date, match_keywords: r.match_keywords }))
  ];

  return expectedItems.map((expected) => {
    const matches = candidates
      .map((tx) => {
        const scored = scoreMatch(expected, tx);
        return scored ? { transaction: tx, ...scored } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    const ambiguous = matches.length > 1 && (matches[0].score - matches[1].score) <= 10;
    return { expected, matches, ambiguous };
  }).filter((s) => s.matches.length > 0);
}

export function confirmReconcile(payload = {}) {
  requirePlainObject(payload);
  const { kind } = payload;
  requireEnum(kind, ['bill', 'recurring'], 'kind');
  const id = requirePositiveInteger(Number(payload.id), 'id');
  const txId = optionalId(payload.transaction_id, 'transaction_id');
  if (!txId) throw createHttpError(400, 'Indica o movimento em "transaction_id".');
  const tx = transactionRepo.findById(txId);
  if (!tx) throw createHttpError(404, 'Movimento não encontrado.');
  // Um movimento só reconcilia uma vez.
  if (planningRepo.transactionAlreadyReconciled(txId)) {
    throw createHttpError(409, 'Este movimento já foi usado numa reconciliação.');
  }
  const assertAmountMatches = (expectedAmount) => {
    if (Math.sign(expectedAmount) !== Math.sign(tx.amount)) {
      throw createHttpError(400, 'O sinal do movimento não corresponde ao valor esperado.');
    }
    const tolerance = Math.max(1, Math.round(Math.abs(expectedAmount) * 0.01));
    if (Math.abs(Math.abs(expectedAmount) - Math.abs(tx.amount)) > tolerance) {
      throw createHttpError(400, 'O valor do movimento não corresponde ao valor esperado.');
    }
  };

  if (kind === 'bill') {
    const bill = planningRepo.findBillById(id);
    if (!bill) throw createHttpError(404, 'Fatura não encontrada.');
    if (bill.status !== 'PENDING') throw createHttpError(409, 'A fatura já não está pendente.');
    assertAmountMatches(bill.amount);
    return { bill: withEffectiveStatus(planningRepo.markBillPaid(id, txId)) };
  }

  const recurring = planningRepo.findRecurringById(id);
  if (!recurring) throw createHttpError(404, 'Pagamento recorrente não encontrado.');
  if (!recurring.is_active) throw createHttpError(400, 'Este pagamento recorrente está inativo.');
  assertAmountMatches(recurring.amount);
  const anchor = recurring.next_due_date;
  const interval = Math.min(Math.max(1, recurring.interval_count || 1), 52);
  let next = anchor;
  let guard = 0;
  while (next <= tx.date && guard < 200) {
    guard += 1;
    next = addPeriod(anchor, recurring.periodicity, interval * guard);
  }
  return { recurring: planningRepo.advanceRecurring(id, next, txId) };
}
