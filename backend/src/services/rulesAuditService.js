// Auditoria de regras aprendidas suspeitas: preview só-leitura e pausa
// confirmada reversível. Nunca apaga nem recategoriza movimentos.
import { getDatabase } from '../db/database.js';
import { createHttpError } from '../utils/validation.js';
import { normalizeText } from '../utils/merchant.js';
import { matchPortugueseEntitySpec, resolveSemanticCategoryId } from './automationService.js';

function suspiciousReason(keyword, categories) {
  const text = normalizeText(keyword);
  if (/\b(VENCIMENTO|SALARIO|ORDENADO)\b/.test(text)) {
    return { reason: 'SALARY_PATTERN', suggested_category_id: resolveSemanticCategoryId('SALARY', categories) };
  }
  const spec = matchPortugueseEntitySpec(keyword);
  if (spec && spec.confidence >= 92) {
    return { reason: 'KNOWN_ENTITY', suggested_category_id: resolveSemanticCategoryId(spec.semanticKey, categories) };
  }
  if (/\b(LDA|UNIPESSOAL|SGPS|CRL)\b/.test(text) || /\bSEGURO\b/.test(text)) {
    return { reason: 'COMPANY_PATTERN', suggested_category_id: null };
  }
  return null;
}

export function auditSuspiciousRules() {
  const db = getDatabase();
  const categories = db.prepare('SELECT * FROM categories').all();
  const transfers = categories.find((c) => c.name === 'Transferências entre Pessoas');
  if (!transfers) return { rules: [], total: 0 };
  const transactions = db.prepare(
    'SELECT description, category_id FROM transactions').all()
    .map((tx) => ({ ...tx, normalized: normalizeText(tx.description) }));
  const rules = db.prepare(`SELECT * FROM categorization_rules
    WHERE category_id = ? AND COALESCE(is_active, 1) = 1
      AND COALESCE(auto_apply_enabled, 1) = 1 ORDER BY priority, id`).all(transfers.id);
  const flagged = [];
  for (const rule of rules) {
    const hit = suspiciousReason(rule.keyword, categories);
    if (!hit) continue;
    const needle = normalizeText(rule.keyword);
    const affected = transactions.filter((tx) => needle && tx.normalized.includes(needle));
    flagged.push({
      rule_id: rule.id, keyword: rule.keyword, match_type: rule.match_type,
      reason: hit.reason, suggested_category_id: hit.suggested_category_id,
      suggested_category_name: categories.find((c) => c.id === hit.suggested_category_id)?.name || null,
      affected_movements: affected.length,
      affected_uncategorized: affected.filter((tx) => !tx.category_id).length
    });
  }
  return { rules: flagged, total: flagged.length };
}

export function pauseSuspiciousRules(payload = {}) {
  if (payload.confirm !== true) throw createHttpError(400, 'Confirma a pausa das regras selecionadas.');
  const ids = [...new Set((Array.isArray(payload.rule_ids) ? payload.rule_ids : [])
    .map(Number).filter(Boolean))].slice(0, 500);
  if (!ids.length) throw createHttpError(400, 'Seleciona pelo menos uma regra.');
  const allowed = new Set(auditSuspiciousRules().rules.map((r) => r.rule_id));
  if (ids.some((id) => !allowed.has(id))) {
    throw createHttpError(409, 'As regras mudaram entretanto. Atualiza a auditoria.');
  }
  const db = getDatabase();
  return db.transaction(() => {
    const snapshot = ids.map((id) => db.prepare(
      'SELECT id, auto_apply_enabled FROM categorization_rules WHERE id = ?').get(id));
    for (const id of ids) {
      db.prepare('UPDATE categorization_rules SET auto_apply_enabled = 0 WHERE id = ?').run(id);
    }
    const batchId = Number(db.prepare(
      "INSERT INTO audit_log (action, entity, entity_id, details) VALUES ('RULE_AUDIT_PAUSE', 'categorization_rule', NULL, ?)")
      .run(JSON.stringify({ snapshot })).lastInsertRowid);
    return { paused: ids.length, batch_id: batchId };
  })();
}
