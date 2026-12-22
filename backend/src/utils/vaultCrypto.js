// Imports
import crypto from 'node:crypto';

// Variables
export const VAULT_MAGIC = 'FINANCAS-VAULT-V1';
const KEY_LENGTH = 32;
const SCRYPT_OPTIONS = { N: 65536, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const INVALID_MESSAGE = 'Cofre inválido ou credencial incorreta.';
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// --- Helpers ---
function deriveKey(passphrase, salt) {
  return crypto.scryptSync(String(passphrase), salt, KEY_LENGTH, SCRYPT_OPTIONS);
}

function assertPassphrase(passphrase) {
  if (!passphrase || String(passphrase).length < 12) {
    throw new Error('A passphrase do Cofre deve ter pelo menos 12 caracteres.');
  }
}

function assertKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== KEY_LENGTH) {
    throw new Error(INVALID_MESSAGE);
  }
}

function encryptWithKey(plainBuffer, key, aad) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf-8'));
  const data = Buffer.concat([cipher.update(plainBuffer), cipher.final()]);
  return { iv, tag: cipher.getAuthTag(), data };
}

function decryptWithKey(payload, key, iv, tag, aad) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(aad, 'utf-8'));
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

function payloadAad(header) {
  return JSON.stringify({
    magic: header.magic,
    version: header.version,
    generation: header.generation,
    created_at: header.created_at,
    wraps: header.wraps
  });
}

function parseVault(encryptedBuffer) {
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
  if (header.magic !== VAULT_MAGIC || header.version !== 1 || header.cipher !== 'aes-256-gcm'
    || !Number.isInteger(header.generation) || header.generation < 1
    || !header.wraps?.passphrase || !header.wraps?.recovery) {
    throw new Error(INVALID_MESSAGE);
  }
  return { header, payload: encryptedBuffer.subarray(newlineIndex + 1) };
}

function wrapDek(dek, { passphrase, recoveryKeyBytes }) {
  assertPassphrase(passphrase);
  assertKey(recoveryKeyBytes);
  const salt = crypto.randomBytes(16);
  return {
    passphrase: {
      salt: salt.toString('base64'),
      ...encodePart(encryptWithKey(dek, deriveKey(passphrase, salt), `${VAULT_MAGIC}:passphrase`))
    },
    recovery: encodePart(encryptWithKey(dek, recoveryKeyBytes, `${VAULT_MAGIC}:recovery`))
  };
}

function unwrapDek(header, { passphrase, recoveryKeyBytes }) {
  const wraps = header.wraps || {};
  const attempts = [];
  if (recoveryKeyBytes && wraps.recovery) {
    attempts.push(() => {
      assertKey(recoveryKeyBytes);
      const part = decodePart(wraps.recovery, KEY_LENGTH);
      return decryptWithKey(part.data, recoveryKeyBytes, part.iv, part.tag, `${VAULT_MAGIC}:recovery`);
    });
  }
  if (passphrase && wraps.passphrase) {
    attempts.push(() => {
      const salt = Buffer.from(String(wraps.passphrase.salt || ''), 'base64');
      if (salt.length !== 16) throw new Error(INVALID_MESSAGE);
      const part = decodePart(wraps.passphrase, KEY_LENGTH);
      return decryptWithKey(
        part.data, deriveKey(passphrase, salt), part.iv, part.tag, `${VAULT_MAGIC}:passphrase`
      );
    });
  }
  let lastError = null;
  for (const attempt of attempts) {
    try {
      return attempt();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error(INVALID_MESSAGE);
}

// --- Recovery Key ---
export function generateRecoveryKeyBytes() {
  return crypto.randomBytes(KEY_LENGTH);
}

function recoveryChecksum(bytes) {
  return crypto.createHash('sha256').update(bytes).digest().subarray(0, 2);
}

export function formatRecoveryKey(bytes) {
  assertKey(bytes);
  // 2 bytes de checksum no fim: erro de transcrição deteta-se já na
  // reintrodução, sem esperar pela falha de desencriptação.
  bytes = Buffer.concat([bytes, recoveryChecksum(bytes)]);
  let bits = 0;
  let value = 0;
  let encoded = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      encoded += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) encoded += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return encoded.match(/.{1,4}/g).join('-');
}

export function decodeRecoveryKey(text) {
  const normalized = String(text || '')
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/0/g, 'O')
    .replace(/1/g, 'I');
  if (!/^[A-Z2-7]+$/.test(normalized)) throw new Error(INVALID_MESSAGE);
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const char of normalized) {
    value = (value << 5) | BASE32_ALPHABET.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  const decoded = Buffer.from(bytes);
  if (decoded.length === KEY_LENGTH) return decoded; // formato legado, sem checksum
  if (decoded.length !== KEY_LENGTH + 2) throw new Error(INVALID_MESSAGE);
  const key = decoded.subarray(0, KEY_LENGTH);
  if (!crypto.timingSafeEqual(decoded.subarray(KEY_LENGTH), recoveryChecksum(key))) {
    throw new Error(INVALID_MESSAGE);
  }
  return Buffer.from(key);
}

// --- Public API ---
export function isVaultBuffer(buffer) {
  return Buffer.isBuffer(buffer)
    && buffer.subarray(0, 128).toString('utf-8').includes(VAULT_MAGIC);
}

export function createVault(plainBuffer, { passphrase, recoveryKeyBytes }) {
  const dek = crypto.randomBytes(KEY_LENGTH);
  const wraps = wrapDek(dek, { passphrase, recoveryKeyBytes });
  const createdAt = new Date().toISOString();
  const buffer = encryptVaultPayload(plainBuffer, {
    dek, wraps, generation: 1, createdAt
  });
  return { buffer, dek, wraps, generation: 1, createdAt };
}

export function encryptVaultPayload(plainBuffer, { dek, wraps, generation, createdAt }) {
  assertKey(dek);
  const header = {
    magic: VAULT_MAGIC,
    version: 1,
    cipher: 'aes-256-gcm',
    generation,
    created_at: createdAt,
    wraps
  };
  const payload = encryptWithKey(plainBuffer, dek, payloadAad(header));
  const headerBuffer = Buffer.from(`${JSON.stringify({
    ...header,
    iv: payload.iv.toString('base64'),
    tag: payload.tag.toString('base64')
  })}\n`, 'utf-8');
  return Buffer.concat([headerBuffer, payload.data]);
}

export function decryptVault(encryptedBuffer, { passphrase, recoveryKey, recoveryKeyBytes } = {}) {
  const { header, payload } = parseVault(encryptedBuffer);
  const iv = Buffer.from(String(header.iv || ''), 'base64');
  const tag = Buffer.from(String(header.tag || ''), 'base64');
  if (iv.length !== 12 || tag.length !== 16) throw new Error(INVALID_MESSAGE);
  const recoveryBytes = recoveryKeyBytes
    || (recoveryKey ? decodeRecoveryKey(recoveryKey) : null);
  let dek;
  try {
    dek = unwrapDek(header, { passphrase, recoveryKeyBytes: recoveryBytes });
    const plain = decryptWithKey(payload, dek, iv, tag, payloadAad(header));
    return {
      plain,
      dek,
      wraps: header.wraps,
      generation: header.generation,
      createdAt: header.created_at
    };
  } catch (error) {
    if (dek) dek.fill(0);
    throw new Error(INVALID_MESSAGE, { cause: error });
  }
}

export function rewrapVaultPassphrase({ dek, wraps, newPassphrase }) {
  assertKey(dek);
  assertPassphrase(newPassphrase);
  const salt = crypto.randomBytes(16);
  return {
    ...wraps,
    passphrase: {
      salt: salt.toString('base64'),
      ...encodePart(encryptWithKey(
        dek, deriveKey(newPassphrase, salt), `${VAULT_MAGIC}:passphrase`
      ))
    }
  };
}

// Rotação de DEK: chave de dados nova embrulhada pela passphrase atual e
// pela Recovery Key atual (ambas têm de ser apresentadas — sem a Recovery
// Key não há como reembrulhar esse acesso, e gerar uma nova exigiria o
// fluxo de confirmação de guarda).
export function rotateVaultDek({ passphrase, recoveryKeyBytes }) {
  const dek = crypto.randomBytes(KEY_LENGTH);
  const wraps = wrapDek(dek, { passphrase, recoveryKeyBytes });
  return { dek, wraps };
}

export function verifyVaultCredential(encryptedBuffer, credential = {}) {
  const result = decryptVault(encryptedBuffer, credential);
  result.dek.fill(0);
  return true;
}
