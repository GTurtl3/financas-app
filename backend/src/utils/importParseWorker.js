// Worker isolado dos parsers de importação: um ficheiro malicioso que faça
// o parser consumir CPU/memória é terminado por timeout/resourceLimits sem
// derrubar a API. Nunca recebe acesso à base de dados.
import { parentPort, workerData } from 'node:worker_threads';
import { analyzeStatementAsync } from './universalImport.js';
import { readRowsFromBuffer } from './fileReader.js';
import { validateFileMagic } from './importSecurity.js';

try {
  const { mode, buffer, originalName, mapping } = workerData;
  const fileBuffer = Buffer.from(buffer);
  validateFileMagic(fileBuffer, originalName);
  const result = mode === 'rows'
    ? readRowsFromBuffer(fileBuffer, originalName)
    : await analyzeStatementAsync(fileBuffer, originalName, mapping || {});
  parentPort.postMessage({ ok: true, result });
} catch (error) {
  parentPort.postMessage({
    ok: false,
    status: error.status || 422,
    message: error.message || 'Não foi possível processar o ficheiro.'
  });
}
