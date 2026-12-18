// Investimentos: posições, preços manuais/importados (sem chamadas externas),
// rentabilidade e dividendos registados.
import { getDatabase } from '../db/database.js';
import { createHttpError, requireInteger, requireNonEmptyString, requirePositiveInteger, requireValidDate } from '../utils/validation.js';
import { parseAmountUniversal } from '../utils/universalImport.js';

function enrich(position, dividends) {
  const costBasis = Math.round((position.quantity_milli * position.avg_cost_cents) / 1000);
  const value = Math.round((position.quantity_milli * position.current_price_cents) / 1000);
  const dividendsTotal = dividends.reduce((s, d) => s + d.amount_cents, 0);
  const gain = value - costBasis;
  return {
    ...position,
    quantity: position.quantity_milli / 1000,
    cost_basis_cents: costBasis,
    value_cents: value,
    gain_cents: gain,
    gain_percent: costBasis > 0 ? Math.round((gain / costBasis) * 1000) / 10 : 0,
    dividends_cents: dividendsTotal,
    total_return_cents: gain + dividendsTotal,
    total_return_percent: costBasis > 0 ? Math.round(((gain + dividendsTotal) / costBasis) * 1000) / 10 : 0,
    dividends
  };
}

export function listPositions() {
  const db = getDatabase();
  const positions = db.prepare('SELECT * FROM investment_positions ORDER BY is_active DESC, symbol').all();
  const enriched = positions.map((p) => enrich(p,
    db.prepare('SELECT * FROM investment_dividends WHERE position_id = ? ORDER BY date').all(p.id)));
  const active = enriched.filter((p) => p.is_active);
  return {
    positions: enriched,
    totals: {
      cost_basis_cents: active.reduce((s, p) => s + p.cost_basis_cents, 0),
      value_cents: active.reduce((s, p) => s + p.value_cents, 0),
      gain_cents: active.reduce((s, p) => s + p.gain_cents, 0),
      dividends_cents: active.reduce((s, p) => s + p.dividends_cents, 0)
    }
  };
}

function validatePosition(payload, existing = {}) {
  const quantityMilli = payload.quantity_milli !== undefined
    ? requireInteger(payload.quantity_milli, 'quantity_milli')
    : payload.quantity !== undefined ? Math.round(Number(payload.quantity) * 1000)
      : existing.quantity_milli ?? 0;
  if (!Number.isFinite(quantityMilli) || quantityMilli < 0) {
    throw createHttpError(400, 'Quantidade inválida.');
  }
  const nonNegative = (value, field, fallback) => {
    const result = value !== undefined ? requireInteger(value, field) : fallback ?? 0;
    if (result < 0) throw createHttpError(400, `${field} não pode ser negativo.`);
    return result;
  };
  return {
    symbol: payload.symbol !== undefined ? requireNonEmptyString(payload.symbol, 'symbol').toUpperCase() : existing.symbol,
    name: payload.name !== undefined ? String(payload.name) : existing.name ?? '',
    asset_type: payload.asset_type !== undefined ? requireNonEmptyString(payload.asset_type, 'asset_type') : existing.asset_type || 'STOCK',
    quantity_milli: quantityMilli,
    avg_cost_cents: nonNegative(payload.avg_cost_cents, 'avg_cost_cents', existing.avg_cost_cents),
    current_price_cents: nonNegative(payload.current_price_cents, 'current_price_cents', existing.current_price_cents),
    currency: payload.currency !== undefined ? String(payload.currency).trim().toUpperCase() : existing.currency || 'EUR',
    account_id: payload.account_id !== undefined ? payload.account_id : existing.account_id ?? null,
    is_active: payload.is_active !== undefined ? (payload.is_active ? 1 : 0) : existing.is_active ?? 1
  };
}

export function createPosition(payload) {
  const data = validatePosition(payload);
  if (!data.symbol) throw createHttpError(400, 'symbol é obrigatório.');
  const db = getDatabase();
  const result = db.prepare(`INSERT INTO investment_positions
      (symbol, name, asset_type, quantity_milli, avg_cost_cents, current_price_cents, currency, account_id, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(data.symbol, data.name, data.asset_type, data.quantity_milli, data.avg_cost_cents,
      data.current_price_cents, data.currency, data.account_id, data.is_active);
  return listPositions().positions.find((p) => p.id === Number(result.lastInsertRowid));
}

export function updatePosition(id, payload) {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM investment_positions WHERE id = ?').get(id);
  if (!existing) throw createHttpError(404, 'Posição não encontrada.');
  const data = validatePosition(payload, existing);
  db.prepare(`UPDATE investment_positions SET symbol=?, name=?, asset_type=?, quantity_milli=?,
      avg_cost_cents=?, current_price_cents=?, currency=?, account_id=?, is_active=?, updated_at=datetime('now')
    WHERE id=?`).run(data.symbol, data.name, data.asset_type, data.quantity_milli, data.avg_cost_cents,
    data.current_price_cents, data.currency, data.account_id, data.is_active, id);
  return listPositions().positions.find((p) => p.id === id);
}

export function deletePosition(id) {
  const result = getDatabase().prepare('DELETE FROM investment_positions WHERE id = ?').run(id);
  if (result.changes === 0) throw createHttpError(404, 'Posição não encontrada.');
  return { deleted: true };
}

export function addDividend(positionId, payload) {
  const db = getDatabase();
  if (!db.prepare('SELECT id FROM investment_positions WHERE id = ?').get(positionId)) {
    throw createHttpError(404, 'Posição não encontrada.');
  }
  const amount = requirePositiveInteger(payload.amount_cents, 'amount_cents');
  const date = requireValidDate(payload.date || new Date().toISOString().slice(0, 10), 'date');
  const result = db.prepare(`INSERT INTO investment_dividends (position_id, amount_cents, date, notes)
    VALUES (?, ?, ?, ?)`).run(positionId, amount, date, payload.notes || null);
  return db.prepare('SELECT * FROM investment_dividends WHERE id = ?').get(result.lastInsertRowid);
}

// Importação manual de preços: linhas "SIMBOLO;preço" ou "SIMBOLO,preço".
export function importPrices(csvText) {
  if (typeof csvText !== 'string' || !csvText.trim()) throw createHttpError(400, 'Cola linhas SIMBOLO;preço.');
  const db = getDatabase();
  let updated = 0; const unknown = [];
  for (const line of csvText.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split(/[;,\t]/).map((p) => p.trim());
    if (parts.length < 2) continue;
    const symbol = parts[0].toUpperCase();
    const price = parseAmountUniversal(parts.slice(1).join(','));
    if (price === null || price < 0) continue;
    const result = db.prepare(`UPDATE investment_positions SET current_price_cents=?, updated_at=datetime('now')
      WHERE UPPER(symbol)=?`).run(price, symbol);
    if (result.changes > 0) updated += result.changes; else unknown.push(symbol);
  }
  return { updated, unknown };
}
