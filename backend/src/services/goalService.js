// Objetivos de poupança: meta, prazo, contribuições (ligáveis a movimento),
// progresso e previsão de data ao ritmo atual.
import { getDatabase } from '../db/database.js';
import { createHttpError, optionalId, optionalString, requireInteger, requireNonEmptyString, requirePlainObject, requirePositiveInteger, requireValidDate } from '../utils/validation.js';

function enrich(goal, contributions, today = new Date()) {
  const saved = contributions.reduce((s, c) => s + c.amount_cents, 0);
  const remaining = Math.max(0, goal.target_cents - saved);
  const progress = goal.target_cents > 0 ? Math.min(100, Math.round((saved / goal.target_cents) * 1000) / 10) : 0;
  let monthlyPace = 0;
  if (contributions.length > 0 && saved > 0) {
    const first = new Date(`${contributions[0].date}T00:00:00Z`);
    const months = Math.max(1, (today - first) / (1000 * 60 * 60 * 24 * 30.44));
    monthlyPace = Math.round(saved / months);
  }
  let forecastDate = null;
  if (remaining === 0) forecastDate = contributions.at(-1)?.date || null;
  else if (monthlyPace > 0) {
    // Ritmo mínimo (ex.: 1 cêntimo/mês) daria uma data absurda/inválida:
    // além de 100 anos, sem previsão em vez de data partida.
    const monthsNeeded = remaining / monthlyPace;
    if (monthsNeeded <= 1200) {
      const forecast = new Date(today.getTime() + monthsNeeded * 30.44 * 24 * 60 * 60 * 1000);
      if (!Number.isNaN(forecast.getTime())) forecastDate = forecast.toISOString().slice(0, 10);
    }
  }
  let requiredMonthly = null;
  if (goal.deadline && remaining > 0) {
    const monthsLeft = Math.max(0.1, (new Date(`${goal.deadline}T00:00:00Z`) - today) / (1000 * 60 * 60 * 24 * 30.44));
    requiredMonthly = Math.ceil(remaining / monthsLeft);
  }
  return { ...goal, saved_cents: saved, remaining_cents: remaining, progress_percent: progress,
    monthly_pace_cents: monthlyPace, forecast_date: forecastDate,
    required_monthly_cents: requiredMonthly, achieved: remaining === 0 && saved > 0, contributions };
}

export function listGoals() {
  const db = getDatabase();
  const goals = db.prepare('SELECT * FROM savings_goals ORDER BY is_active DESC, deadline IS NULL, deadline, name').all();
  return goals.map((goal) => enrich(goal,
    db.prepare('SELECT * FROM goal_contributions WHERE goal_id = ? ORDER BY date, id').all(goal.id)));
}

function validateGoal(payload, existing = {}) {
  requirePlainObject(payload);
  const target = payload.target_cents !== undefined
    ? requirePositiveInteger(payload.target_cents, 'target_cents') : existing.target_cents;
  let deadline = payload.deadline !== undefined ? payload.deadline : existing.deadline ?? null;
  if (deadline) deadline = requireValidDate(deadline, 'deadline');
  return {
    name: payload.name !== undefined ? requireNonEmptyString(payload.name, 'name') : existing.name,
    target_cents: target, deadline,
    account_id: payload.account_id !== undefined ? optionalId(payload.account_id, 'account_id') : existing.account_id ?? null,
    notes: payload.notes !== undefined ? optionalString(payload.notes, 'notes') : existing.notes ?? null,
    is_active: payload.is_active !== undefined ? (payload.is_active ? 1 : 0) : existing.is_active ?? 1
  };
}

export function createGoal(payload) {
  const data = validateGoal(payload);
  if (!data.name || !data.target_cents) throw createHttpError(400, 'name e target_cents são obrigatórios.');
  const db = getDatabase();
  if (data.account_id && !db.prepare('SELECT id FROM accounts WHERE id = ?').get(data.account_id)) {
    throw createHttpError(400, 'A conta indicada não existe.');
  }
  const result = db.prepare(`INSERT INTO savings_goals (name, target_cents, deadline, account_id, notes, is_active)
    VALUES (?, ?, ?, ?, ?, ?)`).run(data.name, data.target_cents, data.deadline, data.account_id, data.notes, data.is_active);
  return listGoals().find((g) => g.id === Number(result.lastInsertRowid));
}

export function updateGoal(id, payload) {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM savings_goals WHERE id = ?').get(id);
  if (!existing) throw createHttpError(404, 'Objetivo não encontrado.');
  const data = validateGoal(payload, existing);
  if (data.account_id && !db.prepare('SELECT id FROM accounts WHERE id = ?').get(data.account_id)) {
    throw createHttpError(400, 'A conta indicada não existe.');
  }
  db.prepare(`UPDATE savings_goals SET name=?, target_cents=?, deadline=?, account_id=?, notes=?, is_active=? WHERE id=?`)
    .run(data.name, data.target_cents, data.deadline, data.account_id, data.notes, data.is_active, id);
  return listGoals().find((g) => g.id === id);
}

export function deleteGoal(id) {
  const result = getDatabase().prepare('DELETE FROM savings_goals WHERE id = ?').run(id);
  if (result.changes === 0) throw createHttpError(404, 'Objetivo não encontrado.');
  return { deleted: true };
}

export function addContribution(goalId, payload) {
  requirePlainObject(payload);
  const db = getDatabase();
  if (!db.prepare('SELECT id FROM savings_goals WHERE id = ?').get(goalId)) {
    throw createHttpError(404, 'Objetivo não encontrado.');
  }
  const amount = requireInteger(payload.amount_cents, 'amount_cents');
  if (amount === 0) throw createHttpError(400, 'amount_cents não pode ser zero.');
  const date = requireValidDate(payload.date || new Date().toISOString().slice(0, 10), 'date');
  const transactionId = optionalId(payload.transaction_id, 'transaction_id');
  if (transactionId && !db.prepare('SELECT id FROM transactions WHERE id = ?').get(transactionId)) {
    throw createHttpError(404, 'Movimento não encontrado.');
  }
  const result = db.prepare(`INSERT INTO goal_contributions (goal_id, amount_cents, date, transaction_id, notes)
    VALUES (?, ?, ?, ?, ?)`).run(goalId, amount, date, transactionId, optionalString(payload.notes, 'notes'));
  return db.prepare('SELECT * FROM goal_contributions WHERE id = ?').get(result.lastInsertRowid);
}

export function deleteContribution(id) {
  const result = getDatabase().prepare('DELETE FROM goal_contributions WHERE id = ?').run(id);
  if (result.changes === 0) throw createHttpError(404, 'Contribuição não encontrada.');
  return { deleted: true };
}
