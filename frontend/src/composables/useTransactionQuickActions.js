// Ações rápidas de movimentos (ADR 006): categoria rápida + regra
// sugerida, auto-ligar/auto-organizar e eliminar, extraídos de
// TransactionsView.vue. Dependências injetadas (estado da vista).
import { ref } from 'vue';
import { useI18n } from '../i18n/index.js';
import { transactionService } from '../services/transactionService.js';
import { ruleService } from '../services/ruleService.js';
import { automationService } from '../services/automationService.js';
import { formatCents } from '../utils/formatters.js';
import { confirmDanger, confirmDialog } from '../services/confirmDialog.js';

export function useTransactionQuickActions({
  categories, errorMessage, runBusy, loadTransactions, loadReferenceData,
  showTemporaryFeedback, removeFromSelection
}) {
  const { t } = useI18n();
  const ruleSuggestion = ref(null);
  const savingRule = ref(false);
  const autoLinking = ref(false);
  const autoOrganizing = ref(false);

  function extractSuggestedKeyword(description) {
    const cleaned = String(description || '')
      .replace(/^compra\s*\*\d+\s*/i, '')
      .replace(/^pagamento\s+/i, '')
      .replace(/^trf\.\s*mb\s*way\s*(para|de)\s*/i, '')
      .replace(/^transfer[eê]ncia\s*(para|de)\s*/i, '')
      .replace(/[.*]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const words = cleaned.split(' ').filter((w) => w.length > 0);
    if (words.length === 0) return '';
    if (words[0].length >= 4 || words.length === 1) return words[0].toUpperCase();
    return `${words[0]} ${words[1]}`.toUpperCase();
  }

  async function handleQuickCategoryChange(tx, value, event) {
    const newCategoryId = value ? Number(value) : null;
    errorMessage.value = '';
    await runBusy(`quick-category:${tx.id}`, async () => {
    try {
      await transactionService.update(tx.id, { category_id: newCategoryId });
      await loadTransactions();

      if (newCategoryId) {
        const cat = categories.value.find((c) => c.id === newCategoryId);
        const keyword = extractSuggestedKeyword(tx.description);
        if (cat && keyword) {
          ruleSuggestion.value = {
            keyword,
            categoryId: newCategoryId,
            categoryName: cat.name
          };
        }
      } else {
        ruleSuggestion.value = null;
      }
    } catch (error) {
      errorMessage.value = error.message;
      event.target.value = tx.category_id || '';
    }
    });
  }

  async function handleSaveQuickRule({ keyword, categoryId, categoryName }) {
    if (savingRule.value) return;
    savingRule.value = true;
    errorMessage.value = '';
    try {
      await ruleService.create({ keyword, match_type: 'CONTAINS', category_id: categoryId });
      const summary = await ruleService.applyRetroactively();
      ruleSuggestion.value = null;
      await loadTransactions();
      showTemporaryFeedback(t('Regra "{0}" → "{1}" guardada! Atualizados {2} movimento(s) semelhantes.', [keyword, categoryName, summary.updated]));
    } catch (error) {
      errorMessage.value = error.message;
    } finally {
      savingRule.value = false;
    }
  }

  async function handleAutoLinkTransfers() {
    if (autoLinking.value) return;
    if (!await confirmDialog(t('Procurar e ligar automaticamente pares de transferências internas (mesmo valor, sinais opostos, contas diferentes)? Os movimentos ligados deixam de contar como entrada/despesa.'))) return;
    autoLinking.value = true;
    errorMessage.value = '';
    try {
      const res = await transactionService.autoLinkTransfers();
      await loadTransactions();
      if (res.linkedPairsCount > 0) {
        showTemporaryFeedback(t('Foram emparelhados {0} par(es) de transferências internas.', [res.linkedPairsCount]));
      } else {
        showTemporaryFeedback(t('Nenhum novo par de transferências internas encontrado.'));
      }
    } catch (error) {
      errorMessage.value = error.message;
    } finally {
      autoLinking.value = false;
    }
  }

  async function handleAutoOrganizeAll() {
    if (autoOrganizing.value) return;
    if (!await confirmDialog(t('Auto-organizar tudo agora? Aplica as tuas regras explícitas e entidades conhecidas a movimentos sem categoria, cria/associa perfis e liga transferências internas. Heurísticas incertas continuam a aparecer como sugestões para confirmares.'))) return;
    autoOrganizing.value = true;
    errorMessage.value = '';
    try {
      const res = await automationService.autoOrganize();
      await Promise.all([loadReferenceData(), loadTransactions()]);
      const totalCat = res.rulesApplied + res.autoCategorized;
      showTemporaryFeedback(t(
        'Auto-organização concluída: {0} movimento(s) categorizados ({1} por regras, {2} entidades conhecidas), {3} perfil(is) criados, {4} movimento(s) associados a perfis e {5} transferência(s) ligadas.',
        [totalCat, res.rulesApplied, res.autoCategorized, res.profilesCreated, res.transactionsLinkedToProfiles, res.transfersLinked]
      ));
    } catch (error) {
      errorMessage.value = error.message;
    } finally {
      autoOrganizing.value = false;
    }
  }

  async function handleDeleteTransaction(tx) {
    if (!await confirmDanger(t('Eliminar "{0}" ({1})?', [tx.description, formatCents(tx.amount)]))) return;
    errorMessage.value = '';
    await runBusy(`delete:${tx.id}`, async () => {
      try {
        await transactionService.remove(tx.id);
        removeFromSelection(tx.id);
        await loadTransactions();
      } catch (error) {
        errorMessage.value = error.message;
      }
    });
  }

  return {
    ruleSuggestion, savingRule, autoLinking, autoOrganizing,
    handleQuickCategoryChange, handleSaveQuickRule,
    handleAutoLinkTransfers, handleAutoOrganizeAll, handleDeleteTransaction
  };
}
