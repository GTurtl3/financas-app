// Imports
import { Router } from 'express';
import { getVaultStatus } from '../services/vaultService.js';

// --- Public API ---
export function createAuthRouter(auth) {
  const router = Router();
  // O router monta antes do requireAuth geral (status/pair são entrada),
  // por isso os restantes endpoints exigem sessão aqui.
  router.use((req, res, next) => {
    req.session = auth.sessionFromRequest(req);
    const open = ['/status', '/pair', '/unlock', '/logout'].includes(req.path);
    if (open || auth.disabled || auth.hasValidApiToken(req)) return next();
    if (!req.session) {
      return res.status(401).json({ error: 'Sessão necessária. Abre a app pelo launcher ou emparelha este dispositivo.' });
    }
    if (req.session.locked) {
      return res.status(423).json({ error: 'Sessão bloqueada. Introduz o PIN.' });
    }
    return next();
  });

  router.get('/status', (req, res) => {
    const vault = getVaultStatus();
    if (auth.disabled) {
      return res.json({
        authenticated: true, locked: false, pin_set: false, auth_disabled: true, vault
      });
    }
    const session = auth.sessionFromRequest(req);
    return res.json({
      authenticated: Boolean(session),
      locked: Boolean(session?.locked),
      pin_set: auth.pinSet(),
      vault
    });
  });

  router.post('/pair', (req, res) => {
    if (!auth.redeemPairing(req, res, req.body?.code)) {
      return res.status(401).json({ error: 'Código de emparelhamento inválido ou expirado.' });
    }
    return res.json({ paired: true });
  });

  router.post('/pairing-code', (req, res) => res.json(auth.issuePairingCode()));

  router.get('/sessions', (req, res) => res.json({ sessions: auth.listSessions(req.session) }));

  router.delete('/sessions/:id', (req, res) => {
    if (!auth.revokeSession(req.params.id)) {
      return res.status(404).json({ error: 'Sessão não encontrada.' });
    }
    return res.json({ revoked: true });
  });

  router.post('/logout', (req, res) => {
    auth.logout(req, res);
    return res.json({ logged_out: true });
  });

  router.post('/lock', (req, res) => {
    if (req.session) req.session.locked = true;
    return res.json({ locked: true });
  });

  router.post('/unlock', (req, res) => {
    const session = auth.sessionFromRequest(req);
    if (!session) return res.status(401).json({ error: 'Sessão necessária. Abre a app pelo launcher ou emparelha este dispositivo.' });
    if (!auth.verifyPin(req.body?.pin)) {
      return res.status(401).json({ error: 'PIN incorreto.' });
    }
    session.locked = false;
    session.lastSeenAt = Date.now();
    return res.json({ locked: false });
  });

  router.post('/pin', (req, res) => {
    try {
      auth.setPin(req.body?.pin, req.body?.auto_lock_minutes);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
    return res.json({ pin_set: true, auto_lock_minutes: auth.autoLockMinutes() });
  });

  router.delete('/pin', (req, res) => {
    auth.removePin();
    return res.json({ pin_set: false });
  });

  return router;
}
