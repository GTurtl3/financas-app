// Imports
import crypto from 'node:crypto';

// Variables
const MAGIC_V1 = 'FINANCAS-BACKUP-ENC-V1';
const MAGIC_V2 = 'FINANCAS-BACKUP-ENC-V2';
const KEY_LENGTH = 32;
const SCRYPT_OPTIONS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const INVALID_MESSAGE = 'Ficheiro de backup encriptado inválido.';

// --- Helpers ---
function deriveKey(passphrase, salt) {
  return crypto.scryptSync(String(passphrase), salt, KEY_LENGTH, SCRYPT_OPTIONS);
}

function assertPassphrase(passphrase) {
  if (!passphrase || String(passphrase).length < 8) {
    throw new Error('A passphrase do backup deve ter pelo menos 8 caracteres.');
  }
}

function assertKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== KEY_LENGTH) {
    throw new Error('Chave de backup inválida.');
  }
}

function encryptWithKey(plainBuffer, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plainBuffer), cipher.final()]);
  return { iv, tag: cipher.getAuthTag(), data };
}

function decryptWithKey(payload, key, iv, tag) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(payload), decipher.final()]);
}

function encodePart(part) {
  return {
    iv: part.iv.toString('base64'),
    tag: part.tag.toString('base64'),
    data: part.data.toString('base64')
  };
}

function decodePart(part, expectedDataLength) {
  if (!part || typeof part !== 'object') throw new Error(INVALID_MESSAGE);
  const iv = Buffer.from(String(part.iv || ''), 'base64');
  const tag = Buffer.from(String(part.tag || ''), 'base64');
  const data = Buffer.from(String(part.data || ''), 'base64');
  if (iv.length !== 12 || tag.length !== 16 || data.length !== expectedDataLength) {
    throw new Error(INVALID_MESSAGE);
  }
  return { iv, tag, data };
}

function parseHeader(encryptedBuffer) {
  if (!Buffer.isBuffer(encryptedBuffer) || encryptedBuffer.length > 200 * 1024 * 1024) {
    throw new Error(INVALID_MESSAGE);
  }
  const newlineIndex = encryptedBuffer.indexOf(0x0a);
  if (newlineIndex < 0 || newlineIndex > 8192) throw new Error(INVALID_MESSAGE);
  let header;
  try {
    header = JSON.parse(encryptedBuffer.subarray(0, newlineIndex).toString('utf-8'));
  } catch {
    throw new Error(INVALID_MESSAGE);
  }
  return { header, payload: encryptedBuffer.subarray(newlineIndex + 1) };
}

// --- Public API ---
export function isEncryptedBackup(buffer) {
  if (!Buffer.isBuffer(buffer)) return false;
  const head = buffer.subarray(0, 128).toString('utf-8');
  return head.includes(MAGIC_V1) || head.includes(MAGIC_V2);
}

/**
 * Formato v1 (legado): linha JSON de cabeçalho + payload AES-256-GCM
 * com chave derivada da passphrase. Mantido para restauro de backups antigos.
 */
export function encryptBackupBuffer(plainBuffer, passphrase) {
  assertPassphrase(passphrase);
  const salt = crypto.randomBytes(16);
  const part = encryptWithKey(plainBuffer, deriveKey(passphrase, salt));
  const header = Buffer.from(
    `${JSON.stringify({
      magic: MAGIC_V1,
      kdf: 'scrypt',
      cipher: 'aes-256-gcm',
      salt: salt.toString('base64'),
      iv: part.iv.toString('base64'),
      tag: part.tag.toString('base64')
    })}\n`,
    'utf-8'
  );
  return Buffer.concat([header, part.data]);
}

export function decryptBackupBuffer(encryptedBuffer, passphrase) {
  const { header, payload } = parseHeader(encryptedBuffer);
  if (header.magic !== MAGIC_V1) throw new Error(INVALID_MESSAGE);
  const salt = Buffer.from(String(header.salt || ''), 'base64');
  const iv = Buffer.from(String(header.iv || ''), 'base64');
  const tag = Buffer.from(String(header.tag || ''), 'base64');
  if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16) throw new Error(INVALID_MESSAGE);
  return decryptWithKey(payload, deriveKey(passphrase, salt), iv, tag);
}

/**
 * Formato v2 (envelope KEK/DEK): uma DEK aleatória encripta a BD e é
 * embrulhada pela chave local (backup.key) e, opcionalmente, por uma
 * passphrase. Qualquer um dos embrulhos chega para restaurar.
 */
export function encryptBackupBufferV2(plainBuffer, { key, passphrase } = {}) {
  assertKey(key);
  if (passphrase) assertPassphrase(passphrase);
  const dek = crypto.randomBytes(KEY_LENGTH);
  const payload = encryptWithKey(plainBuffer, dek);
  const wraps = { key: encodePart(encryptWithKey(dek, key)) };
  if (passphrase) {
    const salt = crypto.randomBytes(16);
    wraps.passphrase = {
      salt: salt.toString('base64'),
      ...encodePart(encryptWithKey(dek, deriveKey(passphrase, salt)))
    };
  }
  const header = Buffer.from(
    `${JSON.stringify({
      magic: MAGIC_V2,
      version: 2,
      cipher: 'aes-256-gcm',
      iv: payload.iv.toString('base64'),
      tag: payload.tag.toString('base64'),
      wraps
    })}\n`,
    'utf-8'
  );
  return Buffer.concat([header, payload.data]);
}

function unwrapDek(header, { key, passphrase }) {
  const wraps = header.wraps || {};
  if (passphrase && wraps.passphrase) {
    const salt = Buffer.from(String(wraps.passphrase.salt || ''), 'base64');
    if (salt.length !== 16) throw new Error(INVALID_MESSAGE);
    const part = decodePart(wraps.passphrase, KEY_LENGTH);
    return decryptWithKey(part.data, deriveKey(passphrase, salt), part.iv, part.tag);
  }
  if (key && wraps.key) {
    assertKey(key);
    const part = decodePart(wraps.key, KEY_LENGTH);
    return decryptWithKey(part.data, key, part.iv, part.tag);
  }
  throw new Error(INVALID_MESSAGE);
}

export function decryptBackupBufferV2(encryptedBuffer, { key, passphrase } = {}) {
  const { header, payload } = parseHeader(encryptedBuffer);
  if (header.magic !== MAGIC_V2 || header.version !== 2) throw new Error(INVALID_MESSAGE);
  const iv = Buffer.from(String(header.iv || ''), 'base64');
  const tag = Buffer.from(String(header.tag || ''), 'base64');
  if (iv.length !== 12 || tag.length !== 16) throw new Error(INVALID_MESSAGE);
  // Se a passphrase falhar mas houver chave local, tenta a chave.
  try {
    return decryptWithKey(payload, unwrapDek(header, { key, passphrase }), iv, tag);
  } catch (error) {
    if (passphrase && key && header.wraps?.key) {
      return decryptWithKey(payload, unwrapDek(header, { key }), iv, tag);
    }
    throw error;
  }
}

/** Desencripta v1 (passphrase) ou v2 (chave local e/ou passphrase). */
export function decryptAnyBackupBuffer(encryptedBuffer, { key, passphrase } = {}) {
  const { header } = parseHeader(encryptedBuffer);
  if (header.magic === MAGIC_V1) return decryptBackupBuffer(encryptedBuffer, passphrase);
  if (header.magic === MAGIC_V2) return decryptBackupBufferV2(encryptedBuffer, { key, passphrase });
  throw new Error(INVALID_MESSAGE);
}
