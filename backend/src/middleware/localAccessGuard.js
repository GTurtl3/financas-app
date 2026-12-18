// Imports
import crypto from 'node:crypto';

// Variables
const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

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

export function isAllowedOrigin(origin, configuredOrigin) {
  if (!origin) return true; // Pedidos sem Origin (ex.: curl local) são filtrados por Host/token.
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (!isLoopbackHostname(parsed.hostname)) return false;
  if (origin === configuredOrigin) return true;
  // Aceita a variante loopback equivalente (localhost <-> 127.0.0.1) na mesma porta.
  try {
    const configured = new URL(configuredOrigin);
    return parsed.protocol === configured.protocol && parsed.port === configured.port;
  } catch {
    return false;
  }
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
export function createLocalAccessGuard({ configuredOrigin, apiToken = '' } = {}) {
  return function localAccessGuard(req, res, next) {
    if (!isLoopbackHostname(hostnameFromHostHeader(req.headers.host))) {
      return forbidden(res, 'Acesso permitido apenas a partir deste computador (loopback).');
    }

    if (!isAllowedOrigin(req.headers.origin, configuredOrigin)) {
      return forbidden(res, 'Origem não autorizada para esta API local.');
    }

    if (req.headers['sec-fetch-site'] === 'cross-site') {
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

export function assertSafeBindConfiguration(host, apiToken = '') {
  if (apiToken && apiToken.length < 16) {
    throw new Error('Configuração insegura: API_TOKEN deve ter pelo menos 16 caracteres.');
  }
  if (!isLoopbackHostname(host) && !apiToken) {
    throw new Error(
      'Configuração insegura: HOST fora de loopback exige API_TOKEN definido (a API não tem login).'
    );
  }
}
