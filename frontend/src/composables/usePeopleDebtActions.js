// Ações de dívidas e acertos (ADR 006): extraído de PeopleDebtsView.vue.
// Dependências injetadas (estado/modais/carregamento/feedback da vista).
import { useI18n } from '../i18n/index.js';
import { debtService } from '../services/debtService.js';
import { confirmDanger } from '../services/confirmDialog.js';

export function usePeopleDebtActions({
  runDebtSave, runSettlementSave, showDebtModal, showSettlementModal,
  preselectedTx, preselectedDebtId, selectedPersonDetail, errorMessage,
  runBusy, loadPeople, showTemporaryFeedback
}) {
  const { t } = useI18n();

  async function handleSaveAvulsaDebt(payload) {
    await runDebtSave(async () => {
      await debtService.createAvulsa(payload);
      showDebtModal.value = false;
      await loadPeople(true);
    });
  }

  function openSettlementModal({ tx = null, debtId = null } = {}) {
    preselectedTx.value = tx;
    preselectedDebtId.value = debtId;
    showSettlementModal.value = true;
  }

  async function handleSaveSettlement(payload) {
    await runSettlementSave(async () => {
      await debtService.createSettlement(payload);
      showSettlementModal.value = false;
      await loadPeople(true);
    });
  }

  async function handleBulkAcceptSuggestions(transactionIds) {
    if (!selectedPersonDetail.value || transactionIds.length === 0) return;
    errorMessage.value = '';
    await runBusy('bulk-settlements', async () => {
      try {
        const res = await debtService.createBulkSettlements(selectedPersonDetail.value.id, transactionIds);
        await loadPeople(true);
        if (res.createdCount === 0) {
          errorMessage.value = t('Nenhum acerto foi registado: os movimentos selecionados já não são elegíveis.');
        } else if (res.skippedCount > 0) {
          showTemporaryFeedback(t('Registado(s) {0} acerto(s) em lote para {1}; {2} ignorado(s) por já não serem elegíveis.', [res.createdCount, selectedPersonDetail.value.name, res.skippedCount]));
        } else {
          showTemporaryFeedback(t('Registado(s) {0} acerto(s) em lote para {1}.', [res.createdCount, selectedPersonDetail.value.name]));
        }
      } catch (error) {
        errorMessage.value = error.message;
      }
    });
  }

  async function handleDeleteDebt(debt) {
    if (!await confirmDanger(t('Eliminar a dívida "{0}"?', [debt.description]))) return;
    errorMessage.value = '';
    await runBusy(`debt-delete:${debt.id}`, async () => {
      try {
        await debtService.remove(debt.id);
        await loadPeople(true);
      } catch (error) {
        errorMessage.value = error.message;
      }
    });
  }

  async function handleDeleteSettlement(settlement) {
    if (!await confirmDanger(t('Desfazer este acerto de contas?'))) return;
    errorMessage.value = '';
    await runBusy(`settlement-delete:${settlement.id}`, async () => {
      try {
        await debtService.removeSettlement(settlement.id);
        await loadPeople(true);
      } catch (error) {
        errorMessage.value = error.message;
      }
    });
  }

  return {
    handleSaveAvulsaDebt, openSettlementModal, handleSaveSettlement,
    handleBulkAcceptSuggestions, handleDeleteDebt, handleDeleteSettlement
  };
}
