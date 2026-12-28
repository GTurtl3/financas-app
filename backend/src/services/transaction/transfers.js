// Pares de transferência interna: preview, auto-link e undo (ADR 006).
// Extraído de transactionService.js sem mudança de comportamento.
import { getDatabase } from '../../db/database.js';
import * as transactionRepo from '../../repositories/transactionRepository.js';
import { assertUndoNoConflict, captureAfterState } from '../auditSnapshot.js';
import { createHttpError } from '../../utils/validation.js';

function getDaysDiffAbs(dateA, dateB) {
  const msA = Date.parse(`${dateA}T00:00:00Z`);
  const msB = Date.parse(`${dateB}T00:00:00Z`);
  return Math.abs(Math.round((msA - msB) / 86400000));
}

// Pista de transferência: sem ela, valor igual em contas diferentes pode
// ser coincidência (salário vs renda) e NÃO se liga automaticamente.
const TRANSFER_HINT = /revolut|santander|top-up|topup|\btrf\b|transfer|mb\s*way|mbway|paypal|curve|wise|bunq|n26|monese|skrill|neteller/i;

function hasTransferHint(outTx, inTx) {
  return outTx.type === 'TRANSFER' || inTx.type === 'TRANSFER'
    || TRANSFER_HINT.test(`${outTx.description} ${inTx.description}`);
}

function scoreTransferPair(outTx, inTx, daysDiff) {
  let score = 100 - daysDiff * 20;
  if (outTx.type === 'TRANSFER' || inTx.type === 'TRANSFER') score += 15;
  if (TRANSFER_HINT.test(`${outTx.description} ${inTx.description}`)) score += 10;
  return score;
}

function buildRankedCandidatePairs(candidates) {
  const outgoing = candidates.filter((t) => t.amount < 0);
  const incoming = candidates.filter((t) => t.amount > 0);
  const scoredPairs = [];

  for (const outTx of outgoing) {
    const absOut = Math.abs(outTx.amount);
    for (const inTx of incoming) {
      if (outTx.account_id === inTx.account_id) continue;
      if (inTx.amount !== absOut) continue;

      const daysDiff = getDaysDiffAbs(outTx.date, inTx.date);
      if (daysDiff > 2) continue;
      if (!hasTransferHint(outTx, inTx)) continue;

      scoredPairs.push({
        outTx,
        inTx,
        score: scoreTransferPair(outTx, inTx, daysDiff)
      });
    }
  }

  return scoredPairs.sort((a, b) => b.score - a.score);
}



// Pares prováveis sem ambiguidade, com confiança para seleção em lote.
// Mesmo algoritmo do auto-link: valor igual, sinais opostos, contas
// diferentes, ±2 dias e pista de transferência (incl. TRF simples).
export function previewInternalTransferPairs() {
  const candidates = transactionRepo.findAutoLinkTransferCandidates();
  const rankedPairs = buildRankedCandidatePairs(candidates);
  const bestScoreById = new Map();
  const bestCountById = new Map();
  for (const pair of rankedPairs) {
    for (const tx of [pair.outTx, pair.inTx]) {
      const best = bestScoreById.get(tx.id);
      if (best === undefined || pair.score > best) {
        bestScoreById.set(tx.id, pair.score);
        bestCountById.set(tx.id, 1);
      } else if (pair.score === best) {
        bestCountById.set(tx.id, bestCountById.get(tx.id) + 1);
      }
    }
  }
  const ambiguous = new Set(
    [...bestCountById.entries()].filter(([, count]) => count > 1).map(([id]) => id)
  );
  const usedIds = new Set();
  const pairs = [];
  for (const item of rankedPairs) {
    if (usedIds.has(item.outTx.id) || usedIds.has(item.inTx.id)) continue;
    if (ambiguous.has(item.outTx.id) || ambiguous.has(item.inTx.id)) continue;
    usedIds.add(item.outTx.id);
    usedIds.add(item.inTx.id);
    const daysDiff = getDaysDiffAbs(item.outTx.date, item.inTx.date);
    const confidence = Math.min(0.99,
      [0.95, 0.9, 0.85][daysDiff]
      + (item.outTx.type === 'TRANSFER' || item.inTx.type === 'TRANSFER' ? 0.03 : 0));
    pairs.push({
      out_transaction: item.outTx,
      in_transaction: item.inTx,
      amount: Math.abs(item.outTx.amount),
      days_diff: daysDiff,
      confidence
    });
  }
  return { pairs, skipped_ambiguous: ambiguous.size };
}

export function autoLinkTransferPairs(payload = {}) {
  const preview = previewInternalTransferPairs();
  let matchedPairs = preview.pairs;
  if (Array.isArray(payload?.pairs)) {
    if (!payload.pairs.length || payload.pairs.length > 500) {
      throw createHttpError(400, 'Seleciona entre 1 e 500 pares para ligar.');
    }
    const byKey = new Map(preview.pairs.map((pair) => [
      [pair.out_transaction.id, pair.in_transaction.id].sort((a, b) => a - b).join(':'), pair
    ]));
    matchedPairs = payload.pairs.map((pair) => {
      if (!Array.isArray(pair) || pair.length !== 2) {
        throw createHttpError(400, 'Par inválido para ligar.');
      }
      const found = byKey.get(pair.map(Number).sort((a, b) => a - b).join(':'));
      if (!found) {
        throw createHttpError(409, 'Os pares mudaram. Atualiza a lista e tenta outra vez.');
      }
      return found;
    });
    if (new Set(matchedPairs.map((pair) => pair.out_transaction.id)).size !== matchedPairs.length) {
      throw createHttpError(400, 'Pares repetidos na seleção.');
    }
  }
  if (payload?.expected_count !== undefined
    && Number(payload.expected_count) !== matchedPairs.length) {
    throw createHttpError(409, 'Os pares mudaram. Atualiza a lista e tenta outra vez.');
  }
  matchedPairs = matchedPairs.map((pair) => ({
    outTx: pair.out_transaction, inTx: pair.in_transaction
  }));
  const db = getDatabase();
  const { linkedPairs, batchId } = db.transaction(() => {
    const snapshot = matchedPairs.flatMap(({ outTx, inTx }) => [outTx, inTx].map((tx) => ({
      transaction_id: tx.id,
      type: tx.type,
      linked_transaction_id: tx.linked_transaction_id ?? null,
      is_locked: tx.is_locked ?? 0,
      classification_source: tx.classification_source ?? 'unclassified',
      review_status: tx.review_status ?? 'needs_review'
    })));
    const linked = matchedPairs.map(({ outTx, inTx }) => {
      const [updatedOut, updatedIn] = transactionRepo.linkPair(
        outTx.id,
        inTx.id,
        'TRANSFER',
        'TRANSFER'
      );
      return { out_transaction: updatedOut, in_transaction: updatedIn };
    });
    let auditId = null;
    if (linked.length) {
      const audit = db.prepare(
        "INSERT INTO audit_log (action, entity, details, after_json) VALUES ('TRANSFER_AUTO_LINK', 'transaction', ?, ?)"
      ).run(JSON.stringify({ snapshot }),
        JSON.stringify(captureAfterState(db, snapshot.map((x) => x.transaction_id))));
      auditId = Number(audit.lastInsertRowid);
    }
    return { linkedPairs: linked, batchId: auditId };
  })();

  return {
    linkedPairsCount: linkedPairs.length,
    pairs: linkedPairs,
    batch_id: batchId,
    undoable: Boolean(batchId),
    skipped_ambiguous: preview.skipped_ambiguous
  };
}

export function undoAutoLinkTransfers(batchId, { force = false } = {}) {
  const db = getDatabase();
  const entry = db.prepare('SELECT * FROM audit_log WHERE id = ?').get(Number(batchId));
  if (!entry || entry.action !== 'TRANSFER_AUTO_LINK' || entry.undone_at) {
    throw createHttpError(400, 'Esta ação não pode ser desfeita.');
  }
  assertUndoNoConflict(db, entry, { force });
  const { snapshot = [] } = JSON.parse(entry.details || '{}');
  return db.transaction(() => {
    for (const item of snapshot) {
      db.prepare(`UPDATE transactions SET type = ?, linked_transaction_id = ?,
          is_locked = ?, classification_source = ?, review_status = ?,
          updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ?`)
        .run(item.type, item.linked_transaction_id ?? null,
          item.is_locked ?? 0, item.classification_source ?? 'unclassified',
          item.review_status ?? 'needs_review', item.transaction_id);
    }
    db.prepare("UPDATE audit_log SET undone_at = datetime('now') WHERE id = ?").run(entry.id);
    return { undone: snapshot.length / 2, batch_id: entry.id };
  })();
}
