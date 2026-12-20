// Imports
import { Router } from 'express';
import { createRateLimiter } from '../middleware/rateLimit.js';
import * as vaultService from '../services/vaultService.js';
import { sensitiveOperations } from '../middleware/idempotency.js';

// --- Public API ---
export function createVaultRouter(auth) {
  const router = Router();
  const sensitiveLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10 });

  // O Cofre exige sessão do dispositivo (ou AUTH_DISABLED em loopback).
  // API_TOKEN de máquina não desbloqueia nem desativa o Cofre.
  router.use((req, res, next) => {
    if (auth.disabled) return next();
    req.session = auth.sessionFromRequest(req);
    if (!req.session) {
      return res.status(401).json({ error: 'Sessão necessária. Abre a app pelo launcher ou emparelha este dispositivo.' });
    }
    auth.maybeAutoLock(req.session);
    if (req.session.locked) {
      return res.status(423).json({ error: 'Sessão bloqueada. Introduz o PIN.', code: 'SESSION_LOCKED' });
    }
    return next();
  });

  function handle(handler) {
    return (req, res, next) => {
      try {
        return res.json(handler(req.body || {}));
      } catch (error) {
        return next(error);
      }
    };
  }

  // Step-up (5 min) nas mutações e no export; status/unlock/lock ficam
  // de fora — unlock já exige a passphrase do Cofre. Mutações passam
  // ainda pelo mutex+cache de idempotência; prepare/export só pelo
  // mutex (a Recovery Key e a BD em claro nunca ficam em cache).
  const recentAuth = auth.requireRecentAuth();
  router.get('/status', (req, res) => res.json(vaultService.getVaultStatus()));
  router.post('/prepare', recentAuth, sensitiveLimiter,
    sensitiveOperations.middleware('vault.prepare', { cache: false }),
    handle(() => vaultService.prepareEnableVault()));
  router.post('/enable', recentAuth, sensitiveLimiter,
    sensitiveOperations.middleware('vault.enable'),
    handle((body) => vaultService.enableVault(body)));
  router.post('/unlock', sensitiveLimiter, handle((body) => vaultService.unlockVault(body)));
  router.post('/lock', handle(() => vaultService.lockVault()));
  router.post('/disable', recentAuth, sensitiveLimiter,
    sensitiveOperations.middleware('vault.disable'),
    handle((body) => vaultService.disableVault(body)));
  router.post('/change-passphrase', recentAuth, sensitiveLimiter,
    sensitiveOperations.middleware('vault.change-passphrase'),
    handle((body) => vaultService.changeVaultPassphrase(body)));
  router.post('/rotate-dek', recentAuth, sensitiveLimiter,
    sensitiveOperations.middleware('vault.rotate-dek'),
    handle((body) => vaultService.rotateVaultDataKey(body)));
  router.post('/delete-pre-vault-backup', recentAuth, sensitiveLimiter,
    sensitiveOperations.middleware('vault.delete-pre-vault-backup'),
    handle((body) => vaultService.deletePreVaultBackup(body)));
  router.post('/export-plain', recentAuth, sensitiveLimiter,
    sensitiveOperations.middleware('vault.export-plain', { cache: false }),
    (req, res, next) => {
      try {
        const plain = vaultService.exportPlainDatabase(req.body || {});
        const today = new Date().toISOString().slice(0, 10);
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="financas-export-${today}.sqlite"`);
        return res.send(plain);
      } catch (error) {
        return next(error);
      }
    });

  return router;
}
