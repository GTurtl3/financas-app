// Fila com concorrência máxima para trabalho pesado (parsers de importação).
// Preparada para o upload múltiplo: vários ficheiros entram na fila e são
// processados 1–2 de cada vez, sem bloquear o processo principal.
// A fila de espera também é limitada: cada job pendente retém o buffer do
// ficheiro em memória, por isso pedidos a mais são recusados (429) em vez
// de acumularem sem teto.
import { createHttpError } from './validation.js';

export function createQueue(concurrency = 2, maxPending = 20) {
  const limit = Math.max(1, Math.min(4, concurrency));
  const pendingLimit = Math.max(0, Math.min(200, Math.floor(maxPending) || 0));
  let active = 0;
  const pending = [];
  const stats = { completed: 0, failed: 0, maxActive: 0, rejected: 0 };

  function pump() {
    while (active < limit && pending.length > 0) {
      const job = pending.shift();
      active += 1;
      stats.maxActive = Math.max(stats.maxActive, active);
      Promise.resolve()
        .then(job.fn)
        .then((result) => { stats.completed += 1; job.resolve(result); })
        .catch((error) => { stats.failed += 1; job.reject(error); })
        .finally(() => { active -= 1; pump(); });
    }
  }

  return {
    run(fn) {
      if (active >= limit && pending.length >= pendingLimit) {
        stats.rejected += 1;
        return Promise.reject(createHttpError(
          429, 'Demasiadas importações em fila. Espera que as atuais terminem e tenta outra vez.'
        ));
      }
      return new Promise((resolve, reject) => {
        pending.push({ fn, resolve, reject });
        pump();
      });
    },
    stats: () => ({ active, pending: pending.length, maxPending: pendingLimit, ...stats })
  };
}
