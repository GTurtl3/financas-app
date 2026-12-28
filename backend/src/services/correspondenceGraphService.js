// Grafo de correspondências (PR2 categorização): classes económicas,
// séries anónimas DD/COB REC e métricas real vs. bruto.
// Uma só fonte de efeito: deduções vêm apenas de links confirmados/auto,
// com teto ABS(amount) por movimento; REFUND/DEBT_SETTLEMENT/TRANSFER já
// têm efeito próprio em stats/effects.js e nunca deduzem outra vez.
import { canonicalDescription, normalizeText } from '../utils/merchant.js';

export const DETECTED_KINDS = [
  'OWN_INTERNAL_TRANSFER', 'REIMBURSEMENT', 'THIRD_PARTY_PASSTHROUGH',
  'SALARY_INCOME', 'MERCHANT_EXPENSE', 'DUPLICATE', 'RECURRING',
  'BANK_FEE_INTEREST', 'ATM_WITHDRAWAL'
];

const FEE_RE = /\b(IMPOSTO( (DE|DO))? SELO|IMP\.? SELO|IS S\/|COMISSAO|JUROS|MANUTENCAO DE CONTA)\b/;
const ATM_RE = /^(LEVANTAMENTO|LEV)\b/;
const SALARY_RE = /\b(VENCIMENTO|SALARIO|ORDENADO)\b/;
const DD_RE = /^(DEBITO DIRETO|COB REC)\b/;
const CAPITAL_RE = /\b(FORMALIZACAO CAPITAL|CAPITAL SOCIAL|SUBSCRICAO CAPITAL|EMI CHQ|CHQ BANC|CHEQUE BANCARIO|EMISSAO CHEQUE)\b/;

export function isCapitalLike(tx) {
  return CAPITAL_RE.test(normalizeText(tx.description || ''));
}

function daysBetween(a, b) {
  return Math.abs((Date.parse(a) - Date.parse(b)) / 86400000);
}

// Classificação determinística de um movimento isolado (sem pares).
export function classifyKind(tx) {
  const text = normalizeText(tx.description || '');
  const canon = canonicalDescription(tx.description || '');
  if (tx.type === 'TRANSFER' || canon.is_wallet_topup) {
    return { kind: 'OWN_INTERNAL_TRANSFER', confidence: canon.is_wallet_topup ? 90 : 100, reasons: ['transfer_or_topup'] };
  }
  if (tx.type === 'REFUND') return { kind: 'REIMBURSEMENT', confidence: 95, reasons: ['refund_type'] };
  if (FEE_RE.test(text)) return { kind: 'BANK_FEE_INTEREST', confidence: 92, reasons: ['bank_fee_pattern'] };
  if (ATM_RE.test(text) && tx.amount < 0) return { kind: 'ATM_WITHDRAWAL', confidence: 92, reasons: ['atm_pattern'] };
  if (SALARY_RE.test(text) && tx.amount > 0) return { kind: 'SALARY_INCOME', confidence: 90, reasons: ['salary_pattern'] };
  if (tx.amount < 0 && canon.normalized_key) {
    return { kind: 'MERCHANT_EXPENSE', confidence: 60, reasons: ['merchant_key'] };
  }
  return { kind: null, confidence: 0, reasons: ['opaque'] };
}

// Candidatos a link entre movimentos (puros, sem escrever na BD).
// Interno/topup: contas diferentes, valor igual, ±5d, pista textual.
// Reembolso: entrada ≤14d após saída, mesma chave, soma ≤ saída.
// Pass-through: entrada/saída simétricas ≤10d, mesma contraparte.
export function detectLinkCandidates(rows) {
  const candidates = [];
  const used = new Set();
  const outs = rows.filter((t) => t.amount < 0 && t.type !== 'TRANSFER');
  const ins = rows.filter((t) => t.amount > 0 && t.type !== 'TRANSFER');
  const byAmount = new Map();
  for (const tx of ins) {
    if (!byAmount.has(tx.amount)) byAmount.set(tx.amount, []);
    byAmount.get(tx.amount).push(tx);
  }
  for (const out of outs) {
    for (const inc of byAmount.get(Math.abs(out.amount)) || []) {
      if (used.has(out.id) || used.has(inc.id)) continue;
      const days = daysBetween(out.date, inc.date);
      const outCanon = canonicalDescription(out.description || '');
      const incCanon = canonicalDescription(inc.description || '');
      const sameKey = outCanon.normalized_key
        && outCanon.normalized_key === incCanon.normalized_key;
      let link = null;
      if (out.account_id !== inc.account_id && days <= 5
        && (outCanon.is_wallet_topup || incCanon.is_wallet_topup
          || /TRF|TRANSFER/.test(normalizeText(`${out.description} ${inc.description}`)))) {
        link = { link_type: 'INTERNAL_TRANSFER', kind: 'OWN_INTERNAL_TRANSFER', confidence: 95 };
      } else if (sameKey && days <= 10) {
        link = { link_type: 'PASSTHROUGH', kind: 'THIRD_PARTY_PASSTHROUGH', confidence: 90 };
      } else if (sameKey && Date.parse(inc.date) >= Date.parse(out.date) && days <= 14) {
        link = { link_type: 'REIMBURSEMENT', kind: 'REIMBURSEMENT', confidence: 95 };
      }
      if (!link) continue;
      used.add(out.id); used.add(inc.id);
      candidates.push({
        ...link, source_tx_id: out.id, target_tx_id: inc.id,
        allocated_cents: Math.abs(out.amount),
        reasons: [`days_${Math.round(days)}`, sameKey ? 'same_key' : 'transfer_hint']
      });
    }
  }
  return candidates;
}

// Séries anónimas DÉBITO DIRETO/COB REC sem credor: cadência 25–35d ou
// 350–380d e valor ±5%. Uma decisão do utilizador nomeia a série inteira.
export function clusterAnonymousDirectDebits(rows) {
  const anonymous = rows
    .filter((t) => t.amount < 0 && DD_RE.test(normalizeText(t.description || ''))
      && !canonicalDescription(t.description || '').normalized_key)
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const series = [];
  for (const tx of anonymous) {
    const match = series.find((s) => {
      if (s.account_id !== tx.account_id) return false;
      const last = s.transactions[s.transactions.length - 1];
      const gap = (Date.parse(tx.date) - Date.parse(last.date)) / 86400000;
      const cadenceOk = (gap >= 25 && gap <= 35) || (gap >= 350 && gap <= 380);
      const amountOk = Math.abs(Math.abs(tx.amount) - s.median_cents) <= s.median_cents * 0.05;
      return cadenceOk && amountOk;
    });
    if (match) {
      match.transactions.push(tx);
      const amounts = match.transactions.map((t) => Math.abs(t.amount)).sort((a, b) => a - b);
      match.median_cents = amounts[Math.floor(amounts.length / 2)];
    } else {
      series.push({
        account_id: tx.account_id, median_cents: Math.abs(tx.amount), transactions: [tx]
      });
    }
  }
  return series
    .filter((s) => s.transactions.length >= 3)
    .map((s, i) => ({
      series_id: `dd-anon-${i + 1}`,
      account_id: s.account_id,
      count: s.transactions.length,
      median_cents: s.median_cents,
      total_cents: s.transactions.reduce((n, t) => n + Math.abs(t.amount), 0),
      transaction_ids: s.transactions.map((t) => t.id),
      cadence_days: Math.round(
        (Date.parse(s.transactions[s.transactions.length - 1].date)
          - Date.parse(s.transactions[0].date)) / 86400000 / (s.transactions.length - 1))
    }));
}

// Real vs. bruto ao cêntimo. Dedução por link com teto por movimento;
// tipos com efeito próprio (TRANSFER/REFUND/DEBT_SETTLEMENT) não deduzem.
export function economicBreakdown(rows, links = []) {
  const byId = new Map(rows.map((t) => [t.id, t]));
  const deducted = new Map();
  const byKind = {};
  for (const link of links) {
    if (link.status === 'REJECTED') continue;
    for (const id of [link.source_tx_id, link.target_tx_id]) {
      const tx = byId.get(id);
      if (!tx || ['TRANSFER', 'REFUND', 'DEBT_SETTLEMENT'].includes(tx.type)) continue;
      const already = deducted.get(id) || 0;
      const room = Math.abs(tx.amount) - already;
      const take = Math.max(0, Math.min(room, link.allocated_cents));
      deducted.set(id, already + take);
    }
    byKind[link.link_type] = (byKind[link.link_type] || 0) + link.allocated_cents;
  }
  let grossIn = 0; let grossOut = 0; let realIn = 0; let realOut = 0;
  let categorizedOut = 0; let unconfirmed = 0;
  let operationalOut = 0; let categorizedOperationalOut = 0;
  let capitalCents = 0; let capitalUnconfirmed = 0;
  let categorizedCount = 0;
  for (const tx of rows) {
    if (tx.type === 'TRANSFER') continue;
    const ded = deducted.get(tx.id) || 0;
    if (tx.amount > 0) { grossIn += tx.amount; realIn += tx.amount - ded; }
    if (tx.category_id) categorizedCount += 1;
    const capital = isCapitalLike(tx);
    if (capital) capitalCents += Math.abs(tx.amount) - ded;
    if (tx.amount < 0) {
      grossOut += Math.abs(tx.amount);
      realOut += Math.abs(tx.amount) - ded;
      if (tx.category_id) categorizedOut += Math.abs(tx.amount) - ded;
      if (!capital) {
        operationalOut += Math.abs(tx.amount) - ded;
        if (tx.category_id) categorizedOperationalOut += Math.abs(tx.amount) - ded;
      }
    }
    if (!tx.category_id && !ded) {
      if (capital) capitalUnconfirmed += Math.abs(tx.amount);
      else unconfirmed += Math.abs(tx.amount);
    }
  }
  return {
    definition: 'real = bruto - links confirmados (uma só fonte de efeito por movimento)',
    gross_income_cents: grossIn,
    gross_expense_cents: grossOut,
    real_income_cents: realIn,
    real_expense_cents: realOut,
    net_cents: realIn - realOut,
    deducted_by_link_type: byKind,
    categorized_expense_pct: operationalOut > 0
      ? Number(((categorizedOperationalOut / operationalOut) * 100).toFixed(1)) : null,
    categorized_expense_gross_pct: realOut > 0
      ? Number(((categorizedOut / realOut) * 100).toFixed(1)) : null,
    operational_expense_cents: operationalOut,
    capital_like_cents: capitalCents,
    capital_unconfirmed_cents: capitalUnconfirmed,
    categorized_count: categorizedCount,
    total_count: rows.length,
    categorized_movements_pct: rows.length
      ? Number(((categorizedCount / rows.length) * 100).toFixed(1)) : null,
    movements_to_80_pct: Math.max(0, Math.ceil(rows.length * 0.8) - categorizedCount),
    unconfirmed_cents: unconfirmed
  };
}
