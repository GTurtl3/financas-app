// Deteção de pares prováveis de transferência interna ainda não ligados.
// Excluídos de receitas/despesas (não altera dados; ligar pares continua manual).
import { BASE_CURRENCY, normalizeCurrency } from '../../utils/currency.js';
import { isUncategorizedTransferLike } from '../../utils/transferLike.js';

const TRANSFER_HINT = /trf|transfer|revolut|santander|top-?up/i;

// Pares prováveis: mesmo valor, contas diferentes, ±2 dias e pista textual
// de transferência/banco.
export function detectInternalTransferIds(rows) {
  const outgoing = rows.filter((t) => t.amount < 0 && t.type !== 'TRANSFER');
  const incoming = rows.filter((t) => t.amount > 0 && t.type !== 'TRANSFER');
  const byAmount = new Map();
  for (const tx of incoming) {
    if (!byAmount.has(tx.amount)) byAmount.set(tx.amount, []);
    byAmount.get(tx.amount).push(tx);
  }
  const pairs = [];
  for (const out of outgoing) {
    for (const inc of byAmount.get(Math.abs(out.amount)) || []) {
      if (out.account_id === inc.account_id) continue;
      if (normalizeCurrency(out.account_currency) !== normalizeCurrency(inc.account_currency)) continue;
      const days = Math.abs((Date.parse(inc.date) - Date.parse(out.date)) / 86400000);
      if (days > 2) continue;
      if (!TRANSFER_HINT.test(`${out.description || ''} ${inc.description || ''}`)) continue;
      pairs.push({ out, inc, days });
    }
  }
  pairs.sort((a, b) => a.days - b.days);
  const used = new Set();
  let amount = 0;
  let count = 0;
  const amountByCurrency = {};
  for (const { out, inc } of pairs) {
    if (used.has(out.id) || used.has(inc.id)) continue;
    used.add(out.id); used.add(inc.id);
    const currency = normalizeCurrency(out.account_currency);
    amountByCurrency[currency] = (amountByCurrency[currency] || 0) + Math.abs(out.amount);
    if (currency === BASE_CURRENCY) amount += Math.abs(out.amount);
    count += 1;
  }
  return { ids: used, pairs: count, amount, amount_by_currency: amountByCurrency };
}

export function excludeInternalTransfers(rows) {
  const detected = detectInternalTransferIds(rows);
  // TRF sem par NUNCA sai dos totais: é meio de pagamento, não natureza.
  // Excluir só entradas (salários/terceiros) criou balanço falso de -160k.
  // Só pares simétricos detetados/ligados saem; sem par fica sinalizado
  // para revisão (trf_unpaired) mas conta como entrada/despesa.
  const trfUnpaired = rows.filter((t) => !detected.ids.has(t.id) && isUncategorizedTransferLike(t));
  const excludedIds = detected.ids;
  return {
    rows: rows.filter((t) => !excludedIds.has(t.id)),
    excludedIds,
    internal_transfers_excluded: {
      pairs: detected.pairs, amount: detected.amount,
      amount_by_currency: detected.amount_by_currency, currency: BASE_CURRENCY,
      trf_unpaired: {
        count: trfUnpaired.length,
        amount_in: trfUnpaired.filter((t) => t.amount > 0).reduce((n, t) => n + t.amount, 0),
        amount_out: trfUnpaired.filter((t) => t.amount < 0).reduce((n, t) => n - t.amount, 0)
      }
    }
  };
}
