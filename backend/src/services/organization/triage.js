// Imports
import * as transactionService from '../transactionService.js';
import * as quarantineRepo from '../../repositories/quarantineRepository.js';
import { isUncategorizedTransferLike } from '../../utils/transferLike.js';
import { isChannelKey, merchantKey } from '../../utils/merchant.js';
import { findDuplicates } from './detection.js';

// Triagem (4 filas) e automatização segura (extraído de
// organizationService, ADR 006): mesma lógica e API pública; as
// dependências do serviço pai entram por injeção para não criar
// ciclo de imports.
export function createTriage({ computeAllSuggestions, loadTagsByTransaction, dismissedDuplicatePairs, applyOrganizationSuggestions }) {
  // --- Triagem: 4 filas limpas (contadores honestos) ---
  // Fila 1 Por categorizar (grupos sem categoria), 2 Transferências por
  // ligar (pares prováveis + TRF sem par), 3 Quarentena & duplicados,
  // 4 Enriquecimento pessoa/tag (opcional, colapsado por defeito na UI).
  // O contador principal conta só ação real: movimentos distintos das
  // filas 1-3 mais itens de quarentena. Enriquecimento (incl. só-tag)
  // nunca inflaciona o contador principal.
  const TRIAGE_LIST_CAP = 200;

  function enrichmentOf(transactions, allSuggestions, tagsByTx) {
    const txById = new Map(transactions.map((tx) => [tx.id, tx]));
    const items = [];
    for (const s of allSuggestions) {
      const tx = txById.get(s.transaction_id);
      if (!tx || s.category_id !== tx.category_id) continue; // categoria = fila 1
      const personChange = s.person_id !== tx.person_id;
      const currentTags = tagsByTx.get(tx.id) || [];
      const tagChange = s.tag_ids.some((id) => !currentTags.includes(id));
      if (personChange || tagChange) {
        items.push({ ...s, enrichment_kind: personChange ? 'person' : 'tag_only' });
      }
    }
    return items;
  }

  function getTriageQueues() {
    const { db, transactions, allSuggestions } = computeAllSuggestions();
    const tagsByTx = loadTagsByTransaction(db);
    const uncat = transactionService.getUncategorizedGroups();
    const preview = transactionService.previewInternalTransferPairs();
    const pairIds = new Set(preview.pairs.flatMap((p) => [p.out_transaction.id, p.in_transaction.id]));
    const unpairedTrf = transactions.filter(
      (tx) => !pairIds.has(tx.id) && !tx.linked_transaction_id && isUncategorizedTransferLike(tx));
    const duplicates = findDuplicates(transactions, dismissedDuplicatePairs(db));
    const quarantinePending = quarantineRepo.countPending();
    const quarantineImpact = db.prepare(
      "SELECT COALESCE(SUM(ABS(amount)), 0) AS impact FROM import_quarantine WHERE status = 'PENDING'"
    ).get().impact;
    const enrichment = enrichmentOf(transactions, allSuggestions, tagsByTx);

    const actionIds = new Set();
    for (const group of uncat.groups) group.transactionIds.forEach((id) => actionIds.add(id));
    pairIds.forEach((id) => actionIds.add(id));
    unpairedTrf.forEach((tx) => actionIds.add(tx.id));
    duplicates.forEach((d) => d.transaction_ids.forEach((id) => actionIds.add(id)));

    return {
      // Definição: movimentos distintos por tratar nas filas 1-3 +
      // itens em quarentena. Enriquecimento fora, sempre.
      main_action_count: actionIds.size + quarantinePending,
      queues: {
        uncategorized: {
          count: uncat.totalUncategorized,
          group_count: uncat.groups.length,
          impact_cents: uncat.groups.reduce((sum, g) => sum + g.impactAmount, 0),
          total_cents: uncat.groups.reduce((sum, g) => sum + g.totalAmount, 0),
          groups: uncat.groups.slice(0, TRIAGE_LIST_CAP).map((g) => ({
            entity_key: g.entityKey, sample_description: g.sampleDescription,
            count: g.count, total_cents: g.totalAmount, impact_cents: g.impactAmount,
            first_date: g.firstDate, last_date: g.lastDate
          })),
          groups_truncated: uncat.groups.length > TRIAGE_LIST_CAP
        },
        transfers: {
          count: preview.pairs.length + unpairedTrf.length,
          pair_count: preview.pairs.length,
          unpaired_trf_count: unpairedTrf.length,
          skipped_ambiguous: preview.skipped_ambiguous,
          impact_cents: preview.pairs.reduce((sum, p) => sum + p.amount, 0)
            + unpairedTrf.reduce((sum, tx) => sum + Math.abs(tx.amount), 0),
          pairs: preview.pairs.slice(0, TRIAGE_LIST_CAP).map((p) => ({
            out_transaction: p.out_transaction, in_transaction: p.in_transaction,
            amount: p.amount, days_diff: p.days_diff, confidence: p.confidence
          })),
          pairs_truncated: preview.pairs.length > TRIAGE_LIST_CAP,
          unpaired_trf: unpairedTrf.slice(0, TRIAGE_LIST_CAP).map((tx) => ({
            id: tx.id, date: tx.date, amount: tx.amount, description: tx.description,
            account_name: tx.account_name || null
          })),
          unpaired_trf_truncated: unpairedTrf.length > TRIAGE_LIST_CAP
        },
        quarantine_duplicates: {
          count: quarantinePending + duplicates.length,
          quarantine_pending: quarantinePending,
          duplicate_pairs: duplicates.length,
          impact_cents: quarantineImpact
            + duplicates.reduce((sum, d) => sum + Math.abs(d.amount), 0),
          duplicates
        },
        enrichment: {
          count: enrichment.length,
          person_count: enrichment.filter((s) => s.enrichment_kind === 'person').length,
          tag_only_count: enrichment.filter((s) => s.enrichment_kind === 'tag_only').length,
          impact_cents: enrichment.reduce((sum, s) => sum + Math.abs(s.amount), 0),
          collapsed_by_default: true,
          included_in_main_count: false,
          suggestions: enrichment.slice(0, TRIAGE_LIST_CAP),
          suggestions_truncated: enrichment.length > TRIAGE_LIST_CAP
        }
      }
    };
  }

  // --- Automatização segura: só exceções ficam para o utilizador ---
  const SAFE_AUTOMATION_THRESHOLD = 0.95;
  const SAFE_AUTOMATION_LARGE_CENTS = 100000; // >= 1000 EUR fica manual
  const SAFE_AUTOMATION_MAX_BATCH = 10000;

  function runSafeAutomation(payload = {}) {
    const { db, transactions, allSuggestions } = computeAllSuggestions();
    const suggestionById = new Map(allSuggestions.map((s) => [s.transaction_id, s]));
    const uncategorized = transactions.filter((tx) => !tx.category_id
      && !['TRANSFER', 'REFUND', 'DEBT_SETTLEMENT'].includes(tx.type));
    const eligible = [];
    const exceptions = { below_threshold: 0, ambiguous: 0, large_amount: 0, locked: 0, deferred: 0 };
    for (const tx of uncategorized) {
      const s = suggestionById.get(tx.id);
      // Canal sem subcomerciante nunca herda categoria por histórico:
      // só uma regra explícita do utilizador pode classificá-lo.
      const channelWithoutRule = isChannelKey(merchantKey(tx.description))
        && !s?.reasons.includes('RULE');
      const safe = !channelWithoutRule && !tx.is_locked
        && Math.abs(tx.amount) < SAFE_AUTOMATION_LARGE_CENTS
        && s?.category_id && s.confidence >= SAFE_AUTOMATION_THRESHOLD && !s.ambiguous
        && s.reasons.some((r) => ['RULE', 'HISTORY', 'KNOWN_ENTITY'].includes(r));
      if (safe && eligible.length < SAFE_AUTOMATION_MAX_BATCH) {
        // Só categoria: pessoa/tag de menor evidência não entra no lote.
        eligible.push({
          transaction_id: tx.id, category_id: s.category_id, person_id: null,
          tag_ids: [], keyword: s.keyword, reasons: s.reasons
        });
      } else if (tx.is_locked) exceptions.locked += 1;
      else if (Math.abs(tx.amount) >= SAFE_AUTOMATION_LARGE_CENTS) exceptions.large_amount += 1;
      else if (safe) exceptions.deferred += 1;
      else if (s?.ambiguous) exceptions.ambiguous += 1;
      else exceptions.below_threshold += 1;
    }
    const applied = eligible.length
      ? applyOrganizationSuggestions(
        { items: eligible, learn: payload.learn === true }, { auto: true })
      : { applied: 0, batch_id: null, learned_rules: 0, learned_aliases: 0, learned_skipped: 0 };
    const remaining = db.prepare(`SELECT COUNT(*) AS n FROM transactions
      WHERE category_id IS NULL AND type NOT IN ('TRANSFER', 'REFUND', 'DEBT_SETTLEMENT')`).get().n;
    return {
      ...applied,
      threshold: SAFE_AUTOMATION_THRESHOLD,
      large_amount_cents: SAFE_AUTOMATION_LARGE_CENTS,
      eligible: eligible.length,
      remaining_uncategorized: remaining,
      exceptions
    };
  }

  return { getTriageQueues, runSafeAutomation };
}
