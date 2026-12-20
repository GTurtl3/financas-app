// Executa parsers de importação em worker_threads com resourceLimits,
// timeout rígido e fila de concorrência 1–2 (configurável por env).
import { Worker } from 'node:worker_threads';
import { createQueue } from './workerQueue.js';
import { importLimits } from './importSecurity.js';
import { createHttpError } from './validation.js';

const limits = importLimits();
const queue = createQueue(limits.parseConcurrency, limits.parseQueueMax);

export function parseQueueStats() {
  return queue.stats();
}

function runWorker({ mode, fileBuffer, originalName, mapping }) {
  const { parseTimeoutMs } = importLimits();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./importParseWorker.js', import.meta.url), {
      // Sem herdar execArgv do processo pai (--watch/--input-type/etc.
      // partem o arranque do worker); o ficheiro é ESM por package.json.
      execArgv: [],
      workerData: { mode, buffer: fileBuffer, originalName, mapping },
      resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 64 }
    });
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate().catch(() => {});
      fn(value);
    };
    const timer = setTimeout(() => {
      finish(reject, createHttpError(422, 'O processamento do ficheiro excedeu o tempo limite.'));
    }, parseTimeoutMs);
    worker.once('message', (message) => {
      if (message.ok) finish(resolve, message.result);
      else finish(reject, createHttpError(message.status || 422, message.message));
    });
    worker.once('error', () => {
      finish(reject, createHttpError(422, 'Não foi possível processar o ficheiro.'));
    });
    worker.once('exit', (code) => {
      if (code !== 0) finish(reject, createHttpError(422, 'Não foi possível processar o ficheiro.'));
    });
  });
}

export function analyzeStatementInWorker(fileBuffer, originalName, mapping = {}) {
  return queue.run(() => runWorker({ mode: 'analyze', fileBuffer, originalName, mapping }));
}

export function readRowsInWorker(fileBuffer, originalName) {
  return queue.run(() => runWorker({ mode: 'rows', fileBuffer, originalName }));
}
