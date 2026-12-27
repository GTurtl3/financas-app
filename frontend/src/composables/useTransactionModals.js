// Modais de movimentos (ADR 006): criar/editar, transferência, divisão
// e ligação, extraídos de TransactionsView.vue. Dependências injetadas
// (carregamento/feedback da vista).
import { ref } from 'vue';
import { useI18n } from '../i18n/index.js';
import { transactionService } from '../services/transactionService.js';
import { debtService } from '../services/debtService.js';
import { useModalSubmission } from './useModalSubmission.js';

export function useTransactionModals({ loadTransactions, showTemporaryFeedback }) {
  const { t } = useI18n();
  const showTxModal = ref(false);
  const editingTx = ref(null);
  const showTransferModal = ref(false);
  const showSplitModal = ref(false);
  const splittingTx = ref(null);
  const showLinkModal = ref(false);
  const linkingTx = ref(null);
  const showGroupsModal = ref(false);

  // Submissão dos modais: busy bloqueia duplo-submit e o erro fica no modal.
  const { busy: txBusy, error: txSubmitError, run: runTxSave, reset: resetTxSave } = useModalSubmission();
  const { busy: transferBusy, error: transferSubmitError, run: runTransferSave, reset: resetTransferSave } = useModalSubmission();
  const { busy: splitBusy, error: splitSubmitError, run: runSplitSave, reset: resetSplitSave } = useModalSubmission();
  const { busy: linkBusy, error: linkSubmitError, run: runLinkSave, reset: resetLinkSave } = useModalSubmission();

  function openCreateModal() {
    editingTx.value = null;
    showTxModal.value = true;
  }

  function openEditModal(tx) {
    editingTx.value = tx;
    showTxModal.value = true;
  }

  function openSplitModal(tx) {
    splittingTx.value = tx;
    showSplitModal.value = true;
  }

  function openLinkModal(tx) {
    linkingTx.value = tx;
    showLinkModal.value = true;
  }

  async function handleSaveTransaction({ id, payload }) {
    await runTxSave(async () => {
      if (id) {
        await transactionService.update(id, payload);
      } else {
        await transactionService.create(payload);
      }
      showTxModal.value = false;
      await loadTransactions();
    });
  }

  async function handleSaveTransfer(payload) {
    await runTransferSave(async () => {
      await transactionService.createTransfer(payload);
      showTransferModal.value = false;
      await loadTransactions();
    });
  }

  async function handleSaveSplit(payload) {
    const saved = await runSplitSave(async () => {
      await debtService.splitTransaction(payload);
      showSplitModal.value = false;
    });
    if (saved) showTemporaryFeedback(t('Divisão registada nas dívidas da(s) pessoa(s).'));
  }

  async function handleSaveLink(payload) {
    const saved = await runLinkSave(async () => {
      await transactionService.linkPair(payload);
      showLinkModal.value = false;
      await loadTransactions();
    });
    if (saved) showTemporaryFeedback(t('Movimentos ligados com sucesso.'));
  }

  return {
    showTxModal, editingTx, showTransferModal, showSplitModal, splittingTx,
    showLinkModal, linkingTx, showGroupsModal,
    txBusy, txSubmitError, resetTxSave, transferBusy, transferSubmitError, resetTransferSave,
    splitBusy, splitSubmitError, resetSplitSave, linkBusy, linkSubmitError, resetLinkSave,
    openCreateModal, openEditModal, openSplitModal, openLinkModal,
    handleSaveTransaction, handleSaveTransfer, handleSaveSplit, handleSaveLink
  };
}
