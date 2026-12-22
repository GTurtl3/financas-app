// Seleção de movimentos (página ou todos os filtrados, com exclusões).
// Extraído de TransactionsView sem mudar comportamento.
import { computed, ref } from 'vue';

export function useTransactionSelection(transactions, totalCount) {
  const selectedIds = ref([]);
  const allFilteredSelected = ref(false);
  const excludedIds = ref([]);

  const selectedCount = computed(() => allFilteredSelected.value
    ? Math.max(totalCount.value - excludedIds.value.length, 0)
    : selectedIds.value.length);
  const isSelected = (id) => allFilteredSelected.value ? !excludedIds.value.includes(id) : selectedIds.value.includes(id);
  const allOnPageSelected = computed(() =>
    transactions.value.length > 0 && transactions.value.every((t) => isSelected(t.id))
  );

  function clearSelection() {
    selectedIds.value = [];
    excludedIds.value = [];
    allFilteredSelected.value = false;
  }
  function toggleSelectAll() {
    const pageIds = transactions.value.map((t) => t.id);
    if (allFilteredSelected.value) {
      excludedIds.value = allOnPageSelected.value
        ? [...new Set([...excludedIds.value, ...pageIds])]
        : excludedIds.value.filter((id) => !pageIds.includes(id));
    } else if (allOnPageSelected.value) {
      selectedIds.value = selectedIds.value.filter((id) => !pageIds.includes(id));
    } else {
      selectedIds.value = [...new Set([...selectedIds.value, ...pageIds])];
    }
  }
  function selectAllFiltered() {
    allFilteredSelected.value = true;
    excludedIds.value = [];
    selectedIds.value = [];
  }
  function toggleRowSelection(txId) {
    if (allFilteredSelected.value) {
      excludedIds.value = excludedIds.value.includes(txId)
        ? excludedIds.value.filter((id) => id !== txId)
        : [...excludedIds.value, txId];
      return;
    }
    if (selectedIds.value.includes(txId)) {
      selectedIds.value = selectedIds.value.filter((id) => id !== txId);
    } else {
      selectedIds.value = [...selectedIds.value, txId];
    }
  }
  function removeFromSelection(txId) {
    selectedIds.value = selectedIds.value.filter((id) => id !== txId);
    excludedIds.value = excludedIds.value.filter((id) => id !== txId);
  }

  return {
    selectedIds, allFilteredSelected, excludedIds,
    selectedCount, isSelected, allOnPageSelected,
    clearSelection, toggleSelectAll, selectAllFiltered, toggleRowSelection, removeFromSelection
  };
}
