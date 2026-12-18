// Imports
import { getDatabase } from '../db/database.js';
import { getVaultStatus } from '../services/vaultService.js';

// Helper Methods
function checkDatabaseConnection() {
  const db = getDatabase();
  const result = db.prepare('SELECT 1 AS alive').get();
  return result?.alive === 1;
}

// Main Logic
export function getHealthStatus(req, res) {
  const vault = getVaultStatus();
  if (vault.locked) {
    // Healthcheck dos instaladores tem de passar com o Cofre bloqueado.
    return res.status(200).json({
      status: 'locked',
      database: 'vault_locked',
      vault,
      timestamp: new Date().toISOString()
    });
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
      message: 'Falha ao verificar ligação à base de dados.',
      details: error.message
    });
  }
}