// Isolamento da suite: cada ficheiro de teste (processo) ganha uma BD
// temporária própria quando DB_PATH não está definido, em vez de partilhar
// data/financas.sqlite. Testes que definem o seu DB_PATH não são afetados.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (!process.env.DB_PATH) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-test-'));
  process.env.DB_PATH = path.join(dir, 'financas.sqlite');
  process.on('exit', () => {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
  });
}
