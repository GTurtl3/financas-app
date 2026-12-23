// Seleção em lote reutilizável para qualquer lista/tabela do site:
// todas, nenhuma, por predicado/limiar, toggle individual e itens
// selecionados. items: ref/computed/função -> array; keyFn(item) -> chave.
import { computed, ref, unref } from 'vue';

export function useBatchSelection(items, keyFn = (item) => item.id) {
  const selected = ref(new Set());
  const list = () => {
    const source = typeof items === 'function' ? items() : unref(items);
    return Array.isArray(source) ? source : [];
  };
  const selectedItems = computed(() => list().filter((item) => selected.value.has(keyFn(item))));
  const selectedCount = computed(() => selectedItems.value.length);

  function toggle(item, checked) {
    const next = new Set(selected.value);
    if (checked) next.add(keyFn(item)); else next.delete(keyFn(item));
    selected.value = next;
  }
  function selectAll() {
    selected.value = new Set(list().map(keyFn));
  }
  function selectNone() {
    selected.value = new Set();
  }
  function selectWhere(predicate) {
    selected.value = new Set(list().filter(predicate).map(keyFn));
  }
  function clear() {
    selectNone();
  }
  function isSelected(item) {
    return selected.value.has(keyFn(item));
  }
  return { selected, selectedItems, selectedCount, toggle, selectAll, selectNone, selectWhere, clear, isSelected };
}
