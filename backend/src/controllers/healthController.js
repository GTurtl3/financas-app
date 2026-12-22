// Imports
import { getDatabase } from '../db/database.js';
import { isVaultLocked } from '../services/vaultService.js';

// Helper Methods
function checkDatabaseConnection() {
  const db = getDatabase();
  const result = db.prepare('SELECT 1 AS alive').get();
  return result?.alive === 1;
}

// Main Logic
export function getHealthStatus(req, res) {
  if (isVaultLocked()) {
    // Healthcheck dos instaladores tem de passar com o Cofre bloqueado,
    // sem expor estado do Cofre a quem não está autenticado.
    return res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
  }
  try {
    const isDbAlive = checkDatabaseConnection();

    res.status(200).json({
      status: 'ok',
      database: isDbAlive ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: 'Falha ao verificar ligação à base de dados.'
    });
  }
}