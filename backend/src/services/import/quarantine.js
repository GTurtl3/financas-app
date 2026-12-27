// Quarentena inteligente + sugestões de regras (ADR 006): extraído de
// importService.js sem mudança de comportamento. descriptionSimilarity é
// injetada para não criar ciclo de imports; API pública inalterada.

// Imports
import { getDatabase } from '../../db/database.js';
import * as transactionRepo from '../../repositories/transactionRepository.js';
import * as quarantineRepo from '../../repositories/quarantineRepository.js';
import * as statsRepo from '../../repositories/statsRepository.js';
import { merchantKey, isGenericKeyword } from '../../utils/merchant.js';
import { normalizeText } from '../../utils/numberAndDate.js';
import { createHttpError, isPlainObject, optionalId, requireEnum } from '../../utils/validation.js';
import { snapshotTransactionRefs } from '../../utils/transactionRefs.js';

// Variables
const RESOLVE_ACTIONS = ['IMPORT', 'IGNORE'];

export function createImportQuarantine({ descriptionSimilarity }) {
  // --- Quarentena inteligente: confiança, recomendação e grupos ---
  function quarantineGroupKey(item) {
    const keyword = extractKeyword(item.description) || 'SEM DESCRICAO';
    return `${item.reason}|${keyword}|${item.amount < 0 ? 'OUT' : 'IN'}`;
  }

  function enrichQuarantineItem(item) {
    const similarity = item.matched_description
      ? descriptionSimilarity(item.description, item.matched_description) : 0;
    const sameDate = item.matched_date === item.date;
    const duplicateConfidence = item.reason === 'EXACT_HASH'
      ? 100
      : Math.min(95, Math.round(55 + (similarity * 35) + (sameDate ? 10 : 0)));
    return {
      ...item,
      year: Number(String(item.date).slice(0, 4)) || null,
      duplicate_confidence: duplicateConfidence,
      recommendation: duplicateConfidence >= 85 ? 'IGNORE' : 'REVIEW',
      group_key: quarantineGroupKey(item),
      group_label: extractKeyword(item.description) || item.description
    };
  }

  function listQuarantine(filters = {}) {
    const options = typeof filters === 'number' || filters === null ? { accountId: filters } : filters;
    return quarantineRepo.findAllPending(options.accountId || null)
      .map(enrichQuarantineItem)
      .filter((item) => !options.year || item.year === Number(options.year))
      .filter((item) => !options.minConfidence || item.duplicate_confidence >= Number(options.minConfidence))
      .filter((item) => !options.recommendation || item.recommendation === options.recommendation)
      .filter((item) => !options.search || normalizeText(item.description).toLowerCase()
        .includes(normalizeText(options.search).toLowerCase()));
  }

  function getQuarantineCount() {
    const pending = quarantineRepo.countPending();
    const uncategorized = statsRepo.countUncategorizedTransactions();
    // Badge "Organizar": só contagens SQL baratas. Nunca calcular sugestões
    // aqui: isso varre todos os movimentos e bloqueia o event loop (dashboard
    // e contas ficam em fila). Sugestões calculam-se na aba Limpeza.
    return { pending, uncategorized, suggestions: null, organize_pending: pending + uncategorized };
  }

  function resolveQuarantineItem(id, action, overrides = {}) {
    requireEnum(action, RESOLVE_ACTIONS, 'action');
    if (!isPlainObject(overrides)) throw createHttpError(400, 'Opções de resolução inválidas.');
    const overrideCategoryId = overrides.category_id === undefined
      ? undefined : optionalId(overrides.category_id, 'category_id');
    const overrideType = overrides.type === undefined || overrides.type === null
      ? null : requireEnum(overrides.type,
        ['INCOME', 'EXPENSE', 'TRANSFER', 'REFUND', 'DEBT_SETTLEMENT'], 'type');
    const item = quarantineRepo.findById(id);

    if (!item) {
      throw createHttpError(404, 'Registo em quarentena não encontrado.');
    }
    if (item.status !== 'PENDING') {
      throw createHttpError(409, 'Este registo já foi resolvido anteriormente.');
    }

    const db = getDatabase();
    const runResolve = db.transaction(() => {
      if (action === 'IGNORE') {
        return { quarantine: quarantineRepo.markResolved(id, 'IGNORED'), transaction: null };
      }

      const createdTx = transactionRepo.create({
        account_id: item.account_id,
        category_id: overrideCategoryId !== undefined ? overrideCategoryId : item.suggested_category_id,
        date: item.date,
        amount: item.amount,
        description: item.description,
        type: overrideType || item.suggested_type,
        external_hash: item.external_hash,
        source: 'IMPORT',
        classification_source: overrideCategoryId !== undefined
          ? 'manual' : (item.suggested_category_id ? 'import_heuristic' : 'unclassified'),
        is_locked: overrideCategoryId !== undefined ? 1 : 0
      });

      const updatedQuarantine = quarantineRepo.markResolved(id, 'IMPORTED');
      return { quarantine: updatedQuarantine, transaction: createdTx };
    });

    return runResolve();
  }

  function bulkResolveQuarantine(ids, action) {
    requireEnum(action, RESOLVE_ACTIONS, 'action');
    if (!Array.isArray(ids)) throw createHttpError(400, 'ids tem de ser uma lista.');
    if (ids.length > 2000) throw createHttpError(400, 'Máximo de 2000 registos por lote.');
    const uniqueIds = [...new Set(ids.map(Number).filter(Boolean))];
    if (uniqueIds.length === 0) {
      throw createHttpError(400, 'Indica pelo menos um ID para resolver em lote.');
    }
    const db = getDatabase();
    return db.transaction(() => {
      const snapshot = [];
      for (const id of uniqueIds) {
        const result = resolveQuarantineItem(id, action);
        snapshot.push({ quarantine_id: id, transaction_id: result.transaction?.id || null });
      }
      const audit = db.prepare(
        "INSERT INTO audit_log (action, entity, details) VALUES ('QUARANTINE_BULK', 'import_quarantine', ?)"
      ).run(JSON.stringify({ action, snapshot }));
      return { processed: snapshot.length, batch_id: Number(audit.lastInsertRowid), action };
    })();
  }

  function undoQuarantineBulk(batchId) {
    const db = getDatabase();
    const entry = db.prepare('SELECT * FROM audit_log WHERE id = ?').get(Number(batchId));
    if (!entry || entry.action !== 'QUARANTINE_BULK' || entry.undone_at) {
      throw createHttpError(400, 'Esta ação não pode ser desfeita.');
    }
    const { snapshot = [] } = JSON.parse(entry.details || '{}');
    return db.transaction(() => {
      for (const item of [...snapshot].reverse()) {
        if (item.transaction_id) {
          // Se o movimento importado já foi ligado/acertado entretanto,
          // desfazer apagá-lo-ia e partiria essas referências.
          const refs = snapshotTransactionRefs(db, [item.transaction_id]);
          const tx = db.prepare('SELECT linked_transaction_id FROM transactions WHERE id = ?')
            .get(item.transaction_id);
          if (refs.length > 0 || tx?.linked_transaction_id) {
            throw createHttpError(409, 'Um movimento importado já tem ligações ou acertos; desfaz primeiro essas ligações.');
          }
          db.prepare('DELETE FROM transaction_tags WHERE transaction_id = ?').run(item.transaction_id);
          db.prepare('DELETE FROM transactions WHERE id = ?').run(item.transaction_id);
        }
        db.prepare("UPDATE import_quarantine SET status = 'PENDING', resolved_at = NULL WHERE id = ?")
          .run(item.quarantine_id);
      }
      db.prepare("UPDATE audit_log SET undone_at = datetime('now') WHERE id = ?").run(entry.id);
      return { undone: snapshot.length, batch_id: entry.id };
    })();
  }

  // Sugestões de regras: padrões repetidos sem categoria (sugerir, nunca aplicar)
  function suggestRules(minCount = 3) {
    const db = getDatabase();
    const uncategorized = db.prepare(`
      SELECT description, COUNT(*) AS total
      FROM transactions
      WHERE category_id IS NULL AND type = 'EXPENSE'
      GROUP BY description
    `).all();
    const categorized = db.prepare(`
      SELECT t.description, t.category_id, c.name AS category_name, COUNT(*) AS total
      FROM transactions t
      JOIN categories c ON c.id = t.category_id
      WHERE t.category_id IS NOT NULL
      GROUP BY t.description, t.category_id
    `).all();
    const existingKeywords = new Set(
      db.prepare('SELECT keyword FROM categorization_rules').all()
        .map((r) => normalizeText(r.keyword).toUpperCase())
    );

    const groups = new Map();
    for (const row of uncategorized) {
      const keyword = extractKeyword(row.description);
      if (!keyword || existingKeywords.has(keyword)) continue;
      const group = groups.get(keyword) || { keyword, count: 0, examples: [] };
      group.count += row.total;
      if (group.examples.length < 3) group.examples.push(row.description);
      groups.set(keyword, group);
    }

    const categorizedByKeyword = new Map();
    for (const row of categorized) {
      const keyword = extractKeyword(row.description);
      const current = categorizedByKeyword.get(keyword);
      if (!current || row.total > current.total) categorizedByKeyword.set(keyword, row);
    }
    return [...groups.values()]
      .filter((g) => g.count >= minCount)
      .map((g) => {
        const match = categorizedByKeyword.get(g.keyword);
        return {
          ...g,
          suggested_category_id: match?.category_id || null,
          suggested_category_name: match?.category_name || null
        };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 20);
  }

  // Chave do comerciante/contraparte via normalizador partilhado (NFD):
  // DÉBITO DIRETO nunca vira 'BITO DIRETO' e prefixos genéricos
  // (TRF MBWAY, COMPRA ESTRANG, COB REC...) devolvem null — sem sugestão.
  function extractKeyword(description) {
    const key = merchantKey(description);
    if (!key || isGenericKeyword(key)) return null;
    return key;
  }

  return {
    enrichQuarantineItem, listQuarantine, getQuarantineCount,
    resolveQuarantineItem, bulkResolveQuarantine, undoQuarantineBulk,
    suggestRules
  };
}
