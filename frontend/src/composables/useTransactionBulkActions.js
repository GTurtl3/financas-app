// Ações em lote da vista de movimentos (ADR 006): extraído de
// TransactionsView.vue sem mudança de comportamento. Dependências da
// vista (seleção, filtros, feedback) são injetadas.

// Imports
import { ref } from 'vue';
import { transactionService } from '../services/transactionService.js';
import { undoWithForce } from '../services/undoWithForce.js';
import { confirmDialog } from '../services/confirmDialog.js';

// Acima da maior página (200), ou com "todos os filtrados" (inclui
// páginas não visíveis), qualquer ação em lote pede confirmação
// explícita com ação, contagem e âmbito antes de tocar em dados.
export const BULK_CONFIRM_THRESHOLD = 200;

// Main Logic
export function useTransactionBulkActions({
  t, selection, buildApiFilters, runBusy, loadTransactions,
  showTemporaryFeedback, errorMessage
}) {
  const {
    selectedIds, allFilteredSelected, excludedIds, selectedCount, clearSelection
  } = selection;
  const lastBulkBatchId = ref(null);

  function bulkPayload(extra) {
    if (!allFilteredSelected.value) return { ids: selectedIds.value, ...extra };
    const { limit, offset, sortBy: _s, sortDir: _d, ...filtersOnly } = buildApiFilters();
    return { all_filtered: true, filters: filtersOnly, excluded_ids: excludedIds.value, expected_count: selectedCount.value, ...extra };
  }
  async function confirmBulk(action, { always = false } = {}) {
    const huge = allFilteredSelected.value || selectedCount.value > BULK_CONFIRM_THRESHOLD;
    if (!always && !huge) return true;
    const scope = allFilteredSelected.value
      ? t('todos os filtrados, incluindo páginas não visíveis')
      : t('seleção atual');
    return confirmDialog(t('Confirmas {0} {1} movimento(s) — {2}? Podes desfazer o lote depois.',
      [action, selectedCount.value, scope]), { danger: always });
  }
  async function undoBulk() {
    if (!lastBulkBatchId.value) return;
    errorMessage.value = '';
    await runBusy('bulk-undo', async () => {
      try {
        await undoWithForce((force) => transactionService.bulkUndo(lastBulkBatchId.value, force));
        lastBulkBatchId.value = null;
        clearSelection();
        await loadTransactions();
        showTemporaryFeedback(t('Lote desfeito.'));
      } catch (error) { errorMessage.value = error.message; }
    });
  }
  async function handleBulkCategory(categoryId) {
    if (!await confirmBulk(t('alterar a categoria de'))) return;
    errorMessage.value = '';
    await runBusy('bulk', async () => {
    try {
      const res = await transactionService.bulkUpdate(bulkPayload({ category_id: categoryId }));
      lastBulkBatchId.value = res.batch_id;
      clearSelection();
      await loadTransactions();
      showTemporaryFeedback(t('Categoria atualizada em {0} movimento(s).', [res.updatedCount]));
    } catch (error) {
      errorMessage.value = error.message;
    }
    });
  }

  async function handleBulkType(type) {
    if (!await confirmBulk(t('alterar o tipo de'))) return;
    errorMessage.value = '';
    await runBusy('bulk', async () => {
    try {
      const res = await transactionService.bulkUpdate(bulkPayload({ type }));
      lastBulkBatchId.value = res.batch_id;
      clearSelection();
      await loadTransactions();
      showTemporaryFeedback(t('Tipo atualizado em {0} movimento(s).', [res.updatedCount]));
    } catch (error) {
      errorMessage.value = error.message;
    }
    });
  }

  async function handleBulkTag(tagId) {
    if (!await confirmBulk(t('adicionar a tag a'))) return;
    errorMessage.value = '';
    await runBusy('bulk', async () => {
    try {
      const res = await transactionService.bulkUpdate(bulkPayload({ add_tag_ids: [tagId] }));
      lastBulkBatchId.value = res.batch_id;
      clearSelection();
      await loadTransactions();
      showTemporaryFeedback(t('Tag adicionada a {0} movimento(s).', [res.updatedCount]));
    } catch (error) {
      errorMessage.value = error.message;
    }
    });
  }

  async function handleBulkDelete() {
    if (!await confirmBulk(t('eliminar'), { always: true })) return;
    errorMessage.value = '';
    await runBusy('bulk', async () => {
      try {
        const res = await transactionService.bulkDelete(bulkPayload({}));
        lastBulkBatchId.value = res.batch_id;
        clearSelection();
        await loadTransactions();
        showTemporaryFeedback(t('{0} movimento(s) eliminado(s).', [res.deletedCount]));
      } catch (error) { errorMessage.value = error.message; }
    });
  }

  return {
    lastBulkBatchId, undoBulk,
    handleBulkCategory, handleBulkType, handleBulkTag, handleBulkDelete
  };
}
