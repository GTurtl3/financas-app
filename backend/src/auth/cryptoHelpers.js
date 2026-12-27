// Imports
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Variables
export const BOOTSTRAP_TTL_MS = 60 * 1000;

// --- Helpers ---
// PIN tem pouca entropia (4-8 dígitos): scrypt forte torna o brute-force
// offline caro se auth-settings.json vazar. Parâmetros guardados junto
// do hash; hashes antigos (defaults Node) são atualizados no 1.º uso.
export const PIN_SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export function hashPin(pin, salt, params) {
  // params undefined = hash antigo com os defaults do Node.
  return params
    ? crypto.scryptSync(String(pin), salt, 32, params)
    : crypto.scryptSync(String(pin), salt, 32);
}

// --- Helpers ---
export function restrict(filePath, mode) {
  try { fs.chmodSync(filePath, mode); } catch { /* Windows ignora modos POSIX */ }
}
export function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}
export function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}
export function instanceSecretPath(databasePath) {
  return path.join(path.dirname(databasePath), 'instance.secret');
}
export function ensureInstanceSecret(databasePath) {
  const secretPath = instanceSecretPath(databasePath);
  if (fs.existsSync(secretPath)) {
    restrict(path.dirname(secretPath), 0o700);
    restrict(secretPath, 0o600);
    const existing = Buffer.from(fs.readFileSync(secretPath, 'utf-8').trim(), 'base64');
    if (existing.length === 32) return existing;
    throw new Error('instance.secret inválido.');
  }
  fs.mkdirSync(path.dirname(secretPath), { recursive: true });
  restrict(path.dirname(secretPath), 0o700);
  const secret = crypto.randomBytes(32);
  try {
    fs.writeFileSync(secretPath, `${secret.toString('base64')}\n`, { mode: 0o600, flag: 'wx' });
  } catch (error) {
    if (error.code === 'EEXIST') return ensureInstanceSecret(databasePath);
    throw error;
  }
  restrict(secretPath, 0o600);
  return secret;
}
export function readInstanceSecret(databasePath) {
  const secretPath = instanceSecretPath(databasePath);
  if (!fs.existsSync(secretPath)) return null;
  const secret = Buffer.from(fs.readFileSync(secretPath, 'utf-8').trim(), 'base64');
  return secret.length === 32 ? secret : null;
}
// Código bootstrap stateless: HMAC do segredo da instância, válido 60s.
// O launcher (que tem acesso ao disco/volume) gera-o; o servidor valida-o
// e marca-o como usado (uso único, em RAM).
export function createBootstrapCode(secret, now = Date.now()) {
  const exp = now + BOOTSTRAP_TTL_MS;
  const nonce = crypto.randomBytes(16).toString('base64url');
  const payload = `${exp}.${nonce}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
