// Imports
import crypto from 'node:crypto';

// Variables
const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
// Origens fixas das shells nativas (Capacitor Android/iOS, Tauri).
// Não são wildcard: a sessão continua obrigatória e o cliente nativo
// envia header próprio, o que força preflight CORS.
export const NATIVE_ORIGINS = new Set([
  'https://localhost', 'capacitor://localhost',
  'http://tauri.localhost', 'https://tauri.localhost', 'tauri://localhost'
]);

// Helper Methods
export function hostnameFromHostHeader(hostHeader) {
  if (!hostHeader) return '';
  const host = String(hostHeader).trim().toLowerCase();
  if (host.startsWith('[')) {
    const closing = host.indexOf(']');
    return closing > -1 ? host.slice(0, closing + 1) : host;
  }
  return host.split(':')[0];
}

export function isLoopbackHostname(hostname) {
  return LOOPBACK_HOSTNAMES.has(String(hostname || '').trim().toLowerCase());
}

export function parseAllowedHosts(value = '') {
  return String(value).split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
}

export function isAllowedHostname(hostname, allowedHosts = []) {
  const host = String(hostname || '').trim().toLowerCase();
  return isLoopbackHostname(host) || allowedHosts.includes(host);
}

export function isAllowedOrigin(origin, configuredOrigin, allowedHosts = []) {
  if (!origin) return true; // Pedidos sem Origin (ex.: curl local) são filtrados por Host/token.
  const configuredOrigins = Array.isArray(configuredOrigin) ? configuredOrigin : [configuredOrigin];
  if (configuredOrigins.includes(origin) || NATIVE_ORIGINS.has(origin)) return true;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  // Host explicitamente permitido (ex.: nome Tailscale do próprio PC):
  // a rede privada autentica o dispositivo; nunca é wildcard.
  if (allowedHosts.includes(parsed.hostname.toLowerCase())) return true;
  if (!isLoopbackHostname(parsed.hostname)) return false;
  // Aceita a variante loopback equivalente (localhost <-> 127.0.0.1) na mesma porta.
  return configuredOrigins.some((candidate) => {
    try {
      const configured = new URL(candidate);
      return parsed.protocol === configured.protocol && parsed.port === configured.port;
    } catch {
      return false;
    }
  });
}

function tokensMatch(provided, expected) {
  const providedBuffer = Buffer.from(String(provided || ''));
  const expectedBuffer = Buffer.from(String(expected || ''));
  if (providedBuffer.length !== expectedBuffer.length) return false;
  return crypto.timingSafeEqual(providedBuffer, expectedBuffer);
}

function forbidden(res, message) {
  return res.status(403).json({ error: message });
}

// Main Logic
/**
 * A API não tem contas de utilizador: é local e de uma só pessoa.
 * Este guard fecha as vias realistas de abuso a partir do browser/rede:
 * - Host tem de ser loopback (bloqueia DNS rebinding);
 * - Origin, quando presente, tem de ser o frontend local (bloqueia sites abertos);
 * - Sec-Fetch-Site: cross-site é rejeitado;
 * - Se API_TOKEN estiver definido, é exigido em todos os pedidos
 *   (o proxy do Vite injeta-o; nunca vai para o browser).
 */
export function createLocalAccessGuard({ configuredOrigin, apiToken = '', allowedHosts = [] } = {}) {
  return function localAccessGuard(req, res, next) {
    if (!isAllowedHostname(hostnameFromHostHeader(req.headers.host), allowedHosts)) {
      return forbidden(res, 'Acesso permitido apenas a partir deste computador (loopback).');
    }

    if (!isAllowedOrigin(req.headers.origin, configuredOrigin, allowedHosts)) {
      return forbidden(res, 'Origem não autorizada para esta API local.');
    }

    const nativeClient = NATIVE_ORIGINS.has(req.headers.origin)
      && (req.method === 'OPTIONS' || req.headers['x-financas-client'] === 'native');
    if (req.headers['sec-fetch-site'] === 'cross-site' && !nativeClient) {
      return forbidden(res, 'Pedidos cross-site não são permitidos nesta API local.');
    }

    if (apiToken) {
      const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const provided = req.headers['x-api-token'] || bearer;
      if (!tokensMatch(provided, apiToken)) {
        return res.status(401).json({ error: 'Token de acesso local inválido ou em falta.' });
      }
    }

    return next();
  };
}

export function assertSafeBindConfiguration(host, apiToken = '', { containerLocalOnly = false, authDisabled = false } = {}) {
  if (apiToken && apiToken.length < 16) {
    throw new Error('Configuração insegura: API_TOKEN deve ter pelo menos 16 caracteres.');
  }
  if (authDisabled && !isLoopbackHostname(host) && !containerLocalOnly) {
    throw new Error('Configuração insegura: AUTH_DISABLED só é permitido em loopback.');
  }
  if (!isLoopbackHostname(host) && !apiToken && !containerLocalOnly) {
    throw new Error(
      'Configuração insegura: HOST fora de loopback exige API_TOKEN definido (a API não tem login).'
    );
  }
}
