// Imports
import crypto from 'node:crypto';

// Variables
const MAGIC = 'FINANCAS-BACKUP-ENC-V1';
const KEY_LENGTH = 32;
const SCRYPT_OPTIONS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

// Helper Methods
function deriveKey(passphrase, salt) {
  return crypto.scryptSync(String(passphrase), salt, KEY_LENGTH, SCRYPT_OPTIONS);
}

// Main Logic
/**
 * Formato: linha JSON de cabeçalho + payload AES-256-GCM.
 * A passphrase nunca é guardada; sem ela o backup não é recuperável.
 */
export function encryptBackupBuffer(plainBuffer, passphrase) {
  if (!passphrase || String(passphrase).length < 8) {
    throw new Error('A passphrase do backup deve ter pelo menos 8 caracteres.');
  }
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(passphrase, salt), iv);
  const ciphertext = Buffer.concat([cipher.update(plainBuffer), cipher.final()]);
  const header = Buffer.from(
    `${JSON.stringify({
      magic: MAGIC,
      kdf: 'scrypt',
      cipher: 'aes-256-gcm',
      salt: salt.toString('base64'),
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64')
    })}\n`,
    'utf-8'
  );
  return Buffer.concat([header, ciphertext]);
}

export function decryptBackupBuffer(encryptedBuffer, passphrase) {
  const newlineIndex = encryptedBuffer.indexOf(0x0a);
  if (newlineIndex < 0) throw new Error('Ficheiro de backup encriptado inválido.');
  const header = JSON.parse(encryptedBuffer.subarray(0, newlineIndex).toString('utf-8'));
  if (header.magic !== MAGIC) throw new Error('Ficheiro de backup encriptado inválido.');

  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    deriveKey(passphrase, Buffer.from(header.salt, 'base64')),
    Buffer.from(header.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(header.tag, 'base64'));
  return Buffer.concat([
    decipher.update(encryptedBuffer.subarray(newlineIndex + 1)),
    decipher.final()
  ]);
}
