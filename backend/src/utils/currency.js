// --- Multi-moeda ---
// Sem taxas de câmbio na app, somar contas USD como se fossem EUR mente.
// Os totais principais contam só EUR; o resto vai separado por moeda com
// aviso, para a UI mostrar sem converter.
export const BASE_CURRENCY = 'EUR';

export function normalizeCurrency(value) {
  // Via rápida exata (chamada por movimento nas estatísticas a 60k):
  // código já normalizado devolve-se tal e qual, sem trim/upper/regex.
  if (typeof value === 'string' && value.length === 3) {
    const [a, b, c] = [value.charCodeAt(0), value.charCodeAt(1), value.charCodeAt(2)];
    if (a >= 65 && a <= 90 && b >= 65 && b <= 90 && c >= 65 && c <= 90) return value;
  }
  const currency = String(value || BASE_CURRENCY).trim().toUpperCase();
  return /^[A-Z]{3}$/.test(currency) ? currency : BASE_CURRENCY;
}

// Agrupa [{ currency, amount_cents }] em { EUR: n, USD: n, ... }.
export function totalsByCurrency(entries) {
  const totals = {};
  for (const entry of entries) {
    const currency = normalizeCurrency(entry.currency);
    totals[currency] = (totals[currency] || 0) + (entry.amount_cents || 0);
  }
  return totals;
}

export function multiCurrencyWarning(totals) {
  const others = Object.keys(totals).filter((c) => c !== BASE_CURRENCY);
  if (!others.length) return null;
  return {
    code: 'MULTI_CURRENCY_EXCLUDED',
    currencies: others,
    message: `Totais em ${BASE_CURRENCY}; saldos em ${others.join(', ')} mostrados à parte, sem conversão.`
  };
}
