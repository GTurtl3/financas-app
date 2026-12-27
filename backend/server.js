// Imports
import 'dotenv/config';
import { createApp } from './src/app.js';
import { initDatabase, isVaultPresent } from './src/db/database.js';
import { flushVault, lockVault } from './src/services/vaultService.js';
import { assertSafeBindConfiguration } from './src/middleware/localAccessGuard.js';
import { startAutoBackupScheduler } from './src/services/backupService.js';
import { ensureInstanceSecret } from './src/auth/localAuth.js';
import { resolveDatabasePath } from './src/db/database.js';
import { env } from './src/config/env.js';

// Variables
const HOST = env.host();
const PORT = env.port();

// Main Logic
function startServer() {
  assertSafeBindConfiguration(HOST, env.apiToken(), {
    // Só no contentor: a porta publicada no host é loopback (compose),
    // por isso o bind interno 0.0.0.0 não expõe a app à rede.
    containerLocalOnly: env.containerLocalOnly(),
    authDisabled: env.authDisabled()
  });
  ensureInstanceSecret(resolveDatabasePath());
  if (isVaultPresent(resolveDatabasePath())) {
    // Cofre ativo: arrancar bloqueado, sem abrir/criar BD em claro.
    console.log('Cofre ativo e bloqueado. Desbloqueia na app.');
  } else {
    initDatabase();
  }
  startAutoBackupScheduler();
  const app = createApp();

  const shutdown = () => {
    try { flushVault(); lockVault(); } catch { /* sair na mesma */ }
    process.exit(0);
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  app.listen(PORT, HOST, () => {
    console.log(`Servidor API a correr localmente em http://${HOST}:${PORT}`);
    if (!env.authDisabled()) {
      // URL de uso único (60s) só na consola local/logs do contentor.
      const code = app.locals.auth.bootstrapCode();
      console.log(`Abre a app (válido 60s): http://localhost:${PORT}/auth/bootstrap?code=${encodeURIComponent(code)}`);
    }
  });
}

startServer();