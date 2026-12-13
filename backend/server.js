// Imports
import 'dotenv/config';
import { createApp } from './src/app.js';
import { initDatabase } from './src/db/database.js';

// Variables
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT) || 3001;

// Main Logic
function startServer() {
  initDatabase();
  const app = createApp();

  app.listen(PORT, HOST, () => {
    console.log(`Servidor API a correr localmente em http://${HOST}:${PORT}`);
  });
}

startServer();