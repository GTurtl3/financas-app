// Imports
import { ref } from 'vue';

// --- Public API ---
// Estado de submissão de um modal cujo guardar vive no pai (emit 'save').
// busy bloqueia o duplo-submit (duplo clique, Enter repetido no formulário)
// e o erro da API fica dentro do modal, não na página escondida atrás dele.
// run() devolve true só se a ação concluiu; uma segunda chamada enquanto
// busy é ignorada (idempotência no cliente, sem repetir o pedido).
export function useModalSubmission() {
  const busy = ref(false);
  const error = ref('');

  async function run(action) {
    if (busy.value) return false;
    busy.value = true;
    error.value = '';
    try {
      await action();
      return true;
    } catch (err) {
      error.value = err?.message || String(err);
      return false;
    } finally {
      busy.value = false;
    }
  }

  // Limpa o erro ao fechar/reabrir; nunca durante uma submissão em curso.
  function reset() {
    if (!busy.value) error.value = '';
  }

  return { busy, error, run, reset };
}
