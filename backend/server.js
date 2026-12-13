// Imports
import 'dotenv/config';
import { createApp } from './src/app.js';
import { initDatabase } from './src/db/database.js';

// Variables
const PORT = process.env.PORT || 3001;

// Main Logic
function startServer() {
  initDatabase();
  const app = createApp();

  app.listen(PORT, () => {
    console.log(`Servidor API a correr em http://localhost:${PORT}`);
  });
}

startServer();