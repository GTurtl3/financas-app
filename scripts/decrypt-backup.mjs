// Desencripta um backup .sqlite.enc (v1 com passphrase; v2 com chave ou passphrase).
// Uso (segredos por variável de ambiente para não ficarem no histórico):
//   BACKUP_PASSPHRASE='...' node scripts/decrypt-backup.mjs backup.sqlite.enc financas.sqlite
//   BACKUP_KEY_FILE=backup.key node scripts/decrypt-backup.mjs backup.sqlite.enc financas.sqlite
import fs from 'node:fs';
import { decryptAnyBackupBuffer } from '../backend/src/utils/backupCrypto.js';

const [inputPath, outputPath] = process.argv.slice(2);
const passphrase = process.env.BACKUP_PASSPHRASE || '';
let key = null;
if (process.env.BACKUP_KEY_FILE) {
  key = Buffer.from(fs.readFileSync(process.env.BACKUP_KEY_FILE, 'utf-8').trim(), 'base64');
} else if (process.env.BACKUP_KEY) {
  key = Buffer.from(process.env.BACKUP_KEY.trim(), 'base64');
}

if (!inputPath || !outputPath || (!passphrase && !key)) {
  console.error(
    "Uso: BACKUP_PASSPHRASE='...' ou BACKUP_KEY_FILE=backup.key node scripts/decrypt-backup.mjs <backup.sqlite.enc> <saida.sqlite>"
  );
  process.exit(1);
}
if (fs.existsSync(outputPath)) {
  console.error(`Recuso sobrescrever ${outputPath}. Escolhe outro nome de saída.`);
  process.exit(1);
}

try {
  const decrypted = decryptAnyBackupBuffer(fs.readFileSync(inputPath), { key, passphrase });
  fs.writeFileSync(outputPath, decrypted, { mode: 0o600 });
  console.log(`Backup desencriptado para ${outputPath}.`);
} catch {
  console.error('Falha a desencriptar: passphrase/chave errada ou ficheiro inválido.');
  process.exit(1);
}
