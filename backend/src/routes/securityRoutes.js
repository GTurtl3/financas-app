// Imports
import { Router } from 'express';
import { getSecurityStatus } from '../services/securityService.js';
import { buildAnonymizedDiagnostic } from '../services/diagnosticService.js';
import { assertDesktopLocalRequest, deleteDatabase } from '../services/databaseDeletionService.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { sensitiveOperations } from '../middleware/idempotency.js';

// --- Public API ---
export function createSecurityRouter(auth) {
  const router = Router();
  const sensitiveLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10 });
  router.get('/status', (req, res) => res.json(getSecurityStatus(auth)));
  router.get('/diagnostic', (req, res) => res.json(buildAnonymizedDiagnostic()));
  router.post('/delete-database',
    // Limite primeiro (o PIN vem neste pedido: limitar tentativas),
    // depois PIN fresco sempre — sem janela de 5 min — e só então o
    // check local (senão o clique falhava em silêncio em Docker).
    sensitiveLimiter,
    auth.requireFreshPin(),
    (req, res, next) => {
      try { assertDesktopLocalRequest(req); return next(); } catch (error) { return next(error); }
    },
    sensitiveOperations.middleware('security.delete-database', { cache: false }),
    (req, res, next) => {
      try {
        const result = deleteDatabase(req.body || {}, auth);
        if (result.sessions_revoked) auth.clearSessionCookie(res);
        return res.json(result);
      } catch (error) { return next(error); }
    });
  return router;
}
