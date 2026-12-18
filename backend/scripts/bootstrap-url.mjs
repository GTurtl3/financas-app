// Imprime um URL de arranque de uso único (60s) para o launcher abrir.
// Só quem tem acesso ao disco/volume (dono do computador) o consegue gerar.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBootstrapCode, ensureInstanceSecret } from '../src/auth/localAuth.js';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const databasePath = path.resolve(backendDir, process.env.DB_PATH || '../data/financas.sqlite');
const port = Number(process.env.PORT) || 3001;
const code = createBootstrapCode(ensureInstanceSecret(databasePath));
console.log(`http://localhost:${port}/auth/bootstrap?code=${encodeURIComponent(code)}`);
