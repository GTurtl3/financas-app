// Desencripta um backup .sqlite.enc gerado nas Configurações.
// Uso (a passphrase vai por variável de ambiente para não ficar no histórico):
//   BACKUP_PASSPHRASE='...' node scripts/decrypt-backup.mjs backup.sqlite.enc financas.sqlite
import fs from 'node:fs';
import { decryptBackupBuffer } from '../backend/src/utils/backupCrypto.js';

const [inputPath, outputPath] = process.argv.slice(2);
const passphrase = process.env.BACKUP_PASSPHRASE;

if (!inputPath || !outputPath || !passphrase) {
  console.error(
    "Uso: BACKUP_PASSPHRASE='...' node scripts/decrypt-backup.mjs <backup.sqlite.enc> <saida.sqlite>"
  );
  process.exit(1);
}
if (fs.existsSync(outputPath)) {
  console.error(`Recuso sobrescrever ${outputPath}. Escolhe outro nome de saída.`);
  process.exit(1);
}

try {
  const decrypted = decryptBackupBuffer(fs.readFileSync(inputPath), passphrase);
  fs.writeFileSync(outputPath, decrypted, { mode: 0o600 });
  console.log(`Backup desencriptado para ${outputPath}.`);
} catch {
  console.error('Falha a desencriptar: passphrase errada ou ficheiro inválido.');
  process.exit(1);
}
