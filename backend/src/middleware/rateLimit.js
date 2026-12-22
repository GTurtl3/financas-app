// Rate-limit próprio, sem dependência nova: janela fixa por IP+rota.
// App local de um só utilizador — o objetivo é travar abuso/loop acidental
// em rotas caras ou sensíveis (upload, restauro, auth futura), não escala.
import { createHttpError } from '../utils/validation.js';

export function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 60, message, skip } = {}) {
  const hits = new Map();
  return function rateLimiter(req, res, next) {
    if (skip && skip(req)) return next();
    const now = Date.now();
    // /api e /api/v1 são o mesmo recurso: uma só chave, sem duplicar o teto.
    const routePath = `${req.baseUrl || ''}${req.path || ''}`.replace(/^\/api\/v1(?=\/)/, '/api');
    const key = `${req.ip || req.socket?.remoteAddress || 'local'}:${routePath}`;
    let entry = hits.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
      // Limpeza oportunista para o mapa não crescer sem fim.
      if (hits.size > 1000) {
        for (const [k, v] of hits) if (now >= v.resetAt) hits.delete(k);
      }
    }
    entry.count += 1;
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, max - entry.count)));
    res.setHeader('RateLimit-Reset', String(Math.ceil((entry.resetAt - now) / 1000)));
    if (entry.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      return next(createHttpError(429, message || 'Demasiados pedidos. Aguarda um momento e tenta outra vez.'));
    }
    return next();
  };
}
