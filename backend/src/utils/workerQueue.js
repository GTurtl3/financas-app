// Fila com concorrência máxima para trabalho pesado (parsers de importação).
// Preparada para o upload múltiplo: vários ficheiros entram na fila e são
// processados 1–2 de cada vez, sem bloquear o processo principal.
export function createQueue(concurrency = 2) {
  const limit = Math.max(1, Math.min(4, concurrency));
  let active = 0;
  const pending = [];
  const stats = { completed: 0, failed: 0, maxActive: 0 };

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
      return new Promise((resolve, reject) => {
        pending.push({ fn, resolve, reject });
        pump();
      });
    },
    stats: () => ({ active, pending: pending.length, ...stats })
  };
}
