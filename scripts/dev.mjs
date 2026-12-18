// Arranca backend + frontend com um comando: npm run dev (na raiz).
// O ambiente (ex.: API_TOKEN) é herdado pelos dois processos.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Arrancar o Vite diretamente com Node: spawn de npm.cmd sem shell
// falha com EINVAL no Windows (Node >= 20.12).
const viteBin = path.join(rootDir, 'frontend', 'node_modules', 'vite', 'bin', 'vite.js');

const children = [
  spawn(process.execPath, ['server.js'], {
    cwd: path.join(rootDir, 'backend'),
    stdio: 'inherit',
    env: process.env
  }),
  spawn(process.execPath, [viteBin], {
    cwd: path.join(rootDir, 'frontend'),
    stdio: 'inherit',
    env: process.env
  })
];

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(code), 300).unref();
}

for (const child of children) {
  child.on('exit', (code) => {
    if (!shuttingDown) shutdown(code ?? 1);
  });
  child.on('error', (error) => {
    console.error(error.message);
    shutdown(1);
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
