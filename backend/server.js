// Imports
import 'dotenv/config';
import { createApp } from './src/app.js';
import { initDatabase } from './src/db/database.js';
import { assertSafeBindConfiguration } from './src/middleware/localAccessGuard.js';
import { startAutoBackupScheduler } from './src/services/backupService.js';

// Variables
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT) || 3001;

// Main Logic
function startServer() {
  assertSafeBindConfiguration(HOST, process.env.API_TOKEN || '', {
    // Só no contentor: a porta publicada no host é loopback (compose),
    // por isso o bind interno 0.0.0.0 não expõe a app à rede.
    containerLocalOnly: process.env.CONTAINER_LOCAL_ONLY === '1'
  });
  initDatabase();
  startAutoBackupScheduler();
  const app = createApp();

  app.listen(PORT, HOST, () => {
    console.log(`Servidor API a correr localmente em http://${HOST}:${PORT}`);
  });
}

startServer();