// Configuração por variáveis de ambiente (ADR 006): único sítio do
// backend que lê process.env. Leitura preguiçosa em cada chamada —
// testes e arranque mudam o ambiente em runtime, por isso nada fica
// congelado no import. Scripts de entrada (server/scripts) à parte.

// Helper Methods
function envValue(name, fallback = '') {
  return process.env[name] || fallback;
}

function envFlag(name) {
  return process.env[name] === '1';
}

// Main Logic
export const env = {
  dbPath: () => envValue('DB_PATH', '../data/financas.sqlite'),
  backupPassphrase: () => envValue('BACKUP_PASSPHRASE'),
  containerLocalOnly: () => envFlag('CONTAINER_LOCAL_ONLY'),
  corsOrigin: () => envValue('CORS_ORIGIN', 'http://localhost:5173'),
  allowedOrigin: () => envValue('ALLOWED_ORIGIN'),
  trustProxyLoopback: () => process.env.TRUST_PROXY === 'loopback',
  apiToken: () => envValue('API_TOKEN'),
  allowedHosts: () => envValue('ALLOWED_HOSTS'),
  staticDir: () => envValue('STATIC_DIR'),
  authDisabled: () => envFlag('AUTH_DISABLED'),
  host: () => envValue('HOST', '127.0.0.1'),
  port: () => Number(process.env.PORT) || 3001,
  // Limites de importação: inteiro validado/clampado por quem chama.
  importLimitInt: (name) => Number(process.env[name])
};
