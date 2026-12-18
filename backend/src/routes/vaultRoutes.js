// Imports
import { Router } from 'express';
import { createRateLimiter } from '../middleware/rateLimit.js';
import * as vaultService from '../services/vaultService.js';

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
    if (req.session.locked) {
      return res.status(423).json({ error: 'Sessão bloqueada. Introduz o PIN.' });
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

  router.get('/status', (req, res) => res.json(vaultService.getVaultStatus()));
  router.post('/prepare', sensitiveLimiter, handle(() => vaultService.prepareEnableVault()));
  router.post('/enable', sensitiveLimiter, handle((body) => vaultService.enableVault(body)));
  router.post('/unlock', sensitiveLimiter, handle((body) => vaultService.unlockVault(body)));
  router.post('/lock', handle(() => vaultService.lockVault()));
  router.post('/disable', sensitiveLimiter, handle((body) => vaultService.disableVault(body)));
  router.post('/change-passphrase', sensitiveLimiter, handle((body) => vaultService.changeVaultPassphrase(body)));
  router.post('/delete-pre-vault-backup', sensitiveLimiter, handle((body) => vaultService.deletePreVaultBackup(body)));
  router.post('/export-plain', sensitiveLimiter, (req, res, next) => {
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
