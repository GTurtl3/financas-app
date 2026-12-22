// Busy por ação: a mesma ação (ex.: "pay:3", "create", "bulk-delete") não
// corre duas vezes em paralelo — duplo clique/Enter repetido é ignorado.
// Ações diferentes continuam independentes.
import { ref } from 'vue';

export function useActionBusy() {
  const busyKeys = ref(new Set());

  function isBusy(key) {
    return busyKeys.value.has(key);
  }

  async function run(key, action) {
    if (busyKeys.value.has(key)) return false;
    busyKeys.value = new Set([...busyKeys.value, key]);
    try {
      await action();
      return true;
    } finally {
      const next = new Set(busyKeys.value);
      next.delete(key);
      busyKeys.value = next;
    }
  }

  return { busyKeys, isBusy, run };
}
