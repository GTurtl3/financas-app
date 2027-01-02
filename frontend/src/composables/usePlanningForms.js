// Formulários CRUD do planeamento (ADR 006): recorrentes, faturas,
// orçamentos e reconciliação, extraídos de PlanningView.vue.
// Dependências injetadas (estado/carregamento/feedback da vista).
import { reactive, ref } from 'vue';
import { useI18n } from '../i18n/index.js';
import { planningService } from '../services/planningService.js';
import { budgetService } from '../services/budgetService.js';
import { parseEurosToCents, centsToEuroInput } from '../utils/formatters.js';
import { confirmDanger } from '../services/confirmDialog.js';

export function usePlanningForms({ activeTab, recurring, bills, budgetStatus, errorMessage, loadAll, showSuccess, showError, runBusy }) {
  const { t } = useI18n();
  const editingBudgetId = ref(null);
  const editingRecurringId = ref(null);
  const editingBillId = ref(null);

  const recurringForm = reactive({
    name: '', amountEuros: '', periodicity: 'MONTHLY', interval_count: 1,
    next_due_date: '', account_id: '', category_id: '', tag_id: '', person_id: '',
    match_keywords: '', is_active: true
  });

  const billForm = reactive({
    name: '', amountEuros: '', due_date: '', account_id: '', category_id: '',
    tag_id: '', person_id: ''
  });

  const budgetForm = reactive({
    targetType: 'CATEGORY', category_id: '', tag_id: '', limitEuros: '', rollover_enabled: false
  });

  function optionalId(value) {
    return value === '' ? null : Number(value);
  }

  function resetRecurringForm() {
    editingRecurringId.value = null;
    Object.assign(recurringForm, {
      name: '', amountEuros: '', periodicity: 'MONTHLY', interval_count: 1,
      next_due_date: '', account_id: '', category_id: '', tag_id: '', person_id: '',
      match_keywords: '', is_active: true
    });
  }

  async function submitRecurring() {
    errorMessage.value = '';
    if (parseEurosToCents(recurringForm.amountEuros) === null) { errorMessage.value = t('Valor do recorrente inválido.'); return; }
    await runBusy('recurring-save', async () => {
    const payload = {
      name: recurringForm.name,
      amount: parseEurosToCents(recurringForm.amountEuros),
      periodicity: recurringForm.periodicity,
      interval_count: Number(recurringForm.interval_count) || 1,
      next_due_date: recurringForm.next_due_date,
      account_id: optionalId(recurringForm.account_id),
      category_id: optionalId(recurringForm.category_id),
      tag_id: optionalId(recurringForm.tag_id),
      person_id: optionalId(recurringForm.person_id),
      match_keywords: recurringForm.match_keywords || null,
      is_active: recurringForm.is_active
    };
    try {
      if (editingRecurringId.value) {
        await planningService.updateRecurring(editingRecurringId.value, payload);
        showSuccess(t('Pagamento recorrente atualizado.'));
      } else {
        await planningService.createRecurring(payload);
        showSuccess(t('Pagamento recorrente criado.'));
      }
      resetRecurringForm();
      await loadAll();
    } catch (error) {
      showError(error);
    }
    });
  }

  function startEditRecurring(item) {
    editingRecurringId.value = item.id;
    Object.assign(recurringForm, {
      name: item.name,
      amountEuros: centsToEuroInput(item.amount),
      periodicity: item.periodicity,
      interval_count: item.interval_count,
      next_due_date: item.next_due_date,
      account_id: item.account_id || '',
      category_id: item.category_id || '',
      tag_id: item.tag_id || '',
      person_id: item.person_id || '',
      match_keywords: item.match_keywords || '',
      is_active: Boolean(item.is_active)
    });
  }

  async function removeRecurring(item) {
    if (!await confirmDanger(t('Eliminar o recorrente "{0}"?', [item.name]))) return;
    errorMessage.value = '';
    await runBusy(`recurring-delete:${item.id}`, async () => {
      try {
        await planningService.removeRecurring(item.id);
        if (editingRecurringId.value === item.id) resetRecurringForm();
        await loadAll();
      } catch (error) {
        showError(error);
      }
    });
  }

  async function generateBill(item) {
    errorMessage.value = '';
    await runBusy(`generate-bill:${item.id}`, async () => {
      try {
        await planningService.generateBill(item.id);
        showSuccess(t('Fatura gerada para "{0}".', [item.name]));
        await loadAll();
      } catch (error) {
        showError(error);
      }
    });
  }

  function resetBillForm() {
    editingBillId.value = null;
    Object.assign(billForm, {
      name: '', amountEuros: '', due_date: '', account_id: '',
      category_id: '', tag_id: '', person_id: ''
    });
  }

  async function submitBill() {
    errorMessage.value = '';
    if (parseEurosToCents(billForm.amountEuros) === null) { errorMessage.value = t('Valor da fatura inválido.'); return; }
    await runBusy('bill-save', async () => {
    const payload = {
      name: billForm.name,
      amount: parseEurosToCents(billForm.amountEuros),
      due_date: billForm.due_date,
      account_id: optionalId(billForm.account_id),
      category_id: optionalId(billForm.category_id),
      tag_id: optionalId(billForm.tag_id),
      person_id: optionalId(billForm.person_id)
    };
    try {
      if (editingBillId.value) {
        await planningService.updateBill(editingBillId.value, payload);
        showSuccess(t('Fatura atualizada.'));
      } else {
        await planningService.createBill(payload);
        showSuccess(t('Fatura criada.'));
      }
      resetBillForm();
      await loadAll();
    } catch (error) {
      showError(error);
    }
    });
  }

  function startEditBill(bill) {
    editingBillId.value = bill.id;
    Object.assign(billForm, {
      name: bill.name,
      amountEuros: centsToEuroInput(bill.amount),
      due_date: bill.due_date,
      account_id: bill.account_id || '',
      category_id: bill.category_id || '',
      tag_id: bill.tag_id || '',
      person_id: bill.person_id || ''
    });
  }

  async function setBillStatus(bill, status) {
    errorMessage.value = '';
    await runBusy(`bill-status:${bill.id}`, async () => {
      try {
        await planningService.updateBill(bill.id, { status });
        await loadAll();
      } catch (error) {
        showError(error);
      }
    });
  }

  async function removeBill(bill) {
    if (!await confirmDanger(t('Eliminar a fatura "{0}"?', [bill.name]))) return;
    errorMessage.value = '';
    await runBusy(`bill-delete:${bill.id}`, async () => {
      try {
        await planningService.removeBill(bill.id);
        if (editingBillId.value === bill.id) resetBillForm();
        await loadAll();
      } catch (error) {
        showError(error);
      }
    });
  }

  // Ações reais a partir da lista de previsão/alertas (APIs existentes).
  async function markForecastBillPaid(billId, name) {
    errorMessage.value = '';
    await runBusy(`bill-status:${billId}`, async () => {
      try {
        await planningService.updateBill(billId, { status: 'PAID' });
        showSuccess(t('Fatura "{0}" marcada como paga.', [name]));
        await loadAll();
      } catch (error) { showError(error); }
    });
  }
  function editForecastRecurring(recurringId) {
    const item = recurring.value.find((r) => r.id === recurringId);
    if (!item) return;
    activeTab.value = 'RECURRING';
    startEditRecurring(item);
  }
  function editForecastBill(billId) {
    const bill = bills.value.find((b) => b.id === billId);
    if (!bill) return;
    activeTab.value = 'BILLS';
    startEditBill(bill);
  }
  function budgetTransactionsLink(item) {
    const month = budgetStatus.value?.month;
    const query = {};
    if (item.category_id) query.categoryId = item.category_id;
    if (item.tag_id) query.tagId = item.tag_id;
    if (month) {
      const [y, m] = month.split('-').map(Number);
      query.startDate = `${month}-01`;
      query.endDate = `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
    }
    return { path: '/movimentos', query };
  }

  async function confirmMatch(suggestion, match) {
    errorMessage.value = '';
    await runBusy(`confirm-match:${suggestion.expected.kind}:${suggestion.expected.id}:${match.transaction.id}`, async () => {
    try {
      await planningService.confirmReconcile({
        kind: suggestion.expected.kind,
        id: suggestion.expected.id,
        transaction_id: match.transaction.id
      });
      showSuccess(t('Reconciliado: "{0}".', [suggestion.expected.name]));
      await loadAll();
    } catch (error) {
      showError(error);
    }
    });
  }

  function resetBudgetForm() {
    editingBudgetId.value = null;
    Object.assign(budgetForm, {
      targetType: 'CATEGORY', category_id: '', tag_id: '', limitEuros: '', rollover_enabled: false
    });
  }

  async function submitBudget() {
    errorMessage.value = '';
    const limit = parseEurosToCents(budgetForm.limitEuros);
    if (limit === null || limit <= 0) { errorMessage.value = t('Limite mensal inválido.'); return; }
    await runBusy('budget-save', async () => {
    const payload = {
      category_id: budgetForm.targetType === 'CATEGORY' ? optionalId(budgetForm.category_id) : null,
      tag_id: budgetForm.targetType === 'TAG' ? optionalId(budgetForm.tag_id) : null,
      monthly_limit: parseEurosToCents(budgetForm.limitEuros),
      rollover_enabled: budgetForm.rollover_enabled
    };
    try {
      if (editingBudgetId.value) {
        await budgetService.update(editingBudgetId.value, payload);
        showSuccess(t('Orçamento atualizado.'));
      } else {
        await budgetService.create(payload);
        showSuccess(t('Orçamento criado.'));
      }
      resetBudgetForm();
      await loadAll();
    } catch (error) {
      showError(error);
    }
    });
  }

  function startEditBudget(item) {
    editingBudgetId.value = item.id;
    Object.assign(budgetForm, {
      targetType: item.category_id ? 'CATEGORY' : 'TAG',
      category_id: item.category_id || '',
      tag_id: item.tag_id || '',
      limitEuros: centsToEuroInput(item.monthly_limit),
      rollover_enabled: Boolean(item.rollover_enabled)
    });
  }

  async function removeBudget(item) {
    if (!await confirmDanger(t('Eliminar o orçamento de "{0}"?', [item.name]))) return;
    errorMessage.value = '';
    await runBusy(`budget-delete:${item.id}`, async () => {
      try {
        await budgetService.remove(item.id);
        if (editingBudgetId.value === item.id) resetBudgetForm();
        await loadAll();
      } catch (error) {
        showError(error);
      }
    });
  }

  return {
    editingBudgetId, editingRecurringId, editingBillId, recurringForm, billForm, budgetForm,
    resetRecurringForm, submitRecurring, startEditRecurring, removeRecurring, generateBill,
    resetBillForm, submitBill, startEditBill, setBillStatus, removeBill,
    markForecastBillPaid, editForecastRecurring, editForecastBill, budgetTransactionsLink,
    confirmMatch, resetBudgetForm, submitBudget, startEditBudget, removeBudget
  };
}
