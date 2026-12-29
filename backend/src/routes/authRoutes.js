// Imports
import { Router } from 'express';
import { getVaultStatus } from '../services/vaultService.js';
import { rateLimit } from 'express-rate-limit';

// --- Public API ---
export function createAuthRouter(auth) {
  const router = Router();
  const recentAuth = auth.requireRecentAuth();
  const pinLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false,
    skipSuccessfulRequests: true,
    handler: (req, res) => {
      res.setHeader('Retry-After', String(Math.ceil((req.rateLimit.resetTime - Date.now()) / 1000)));
      res.status(429).json({ error: 'Demasiadas tentativas. Aguarda antes de tentar outra vez.', code: 'PIN_RATE_LIMITED' });
    }
  });
  // O router monta antes do requireAuth geral (status/pair são entrada),
  // por isso os restantes endpoints exigem sessão aqui. API_TOKEN de
  // máquina não substitui a sessão neste router: emparelhar, revogar e
  // mexer no PIN são operações humanas (ver requireRecentAuth).
  router.use((req, res, next) => {
    req.session = auth.sessionFromRequest(req);
    const open = ['/status', '/pair', '/unlock', '/reauthenticate', '/logout'].includes(req.path);
    if (open || auth.disabled) return next();
    if (!req.session) {
      return res.status(401).json({ error: 'Sessão necessária. Abre a app pelo launcher ou emparelha este dispositivo.' });
    }
    auth.maybeAutoLock(req.session);
    if (req.session.locked) {
      return res.status(423).json({ error: 'Sessão bloqueada. Introduz o PIN.', code: 'SESSION_LOCKED' });
    }
    return next();
  });

  router.get('/status', (req, res) => {
    // Só o mínimo para o ecrã de desbloqueio; geração/ficheiros em claro
    // ficam para /vault/status autenticado.
    const fullVault = getVaultStatus();
    const vault = { enabled: fullVault.enabled, locked: fullVault.locked };
    if (auth.disabled) {
      return res.json({
        authenticated: true, locked: false, pin_set: false, auto_lock_minutes: 0,
        auth_disabled: true, vault, reauthenticated_until: null
      });
    }
    const session = auth.sessionFromRequest(req);
    if (session) auth.maybeAutoLock(session);
    return res.json({
      authenticated: Boolean(session),
      locked: Boolean(session?.locked),
      pin_set: auth.pinSet(),
      auto_lock_minutes: auth.autoLockMinutes(),
      reauthenticated_until: auth.reauthenticatedUntil(session),
      vault
    });
  });

  router.post('/pair', pinLimiter, (req, res) => {
    const result = auth.redeemPairing(req, res, req.body?.code);
    if (!result) {
      return res.status(401).json({ error: 'Código de emparelhamento inválido ou expirado.' });
    }
    return res.json(typeof result === 'string' ? { paired: true, session_token: result } : { paired: true });
  });

  router.post('/pairing-code', recentAuth, (req, res) => res.json(auth.issuePairingCode()));

  router.get('/sessions', (req, res) => res.json({ sessions: auth.listSessions(req.session) }));

  router.delete('/sessions/:id', recentAuth, (req, res) => {
    if (!auth.revokeSession(req.params.id)) {
      return res.status(404).json({ error: 'Sessão não encontrada.' });
    }
    return res.json({ revoked: true });
  });

  router.post('/logout', (req, res) => {
    auth.logout(req, res);
    return res.json({ logged_out: true });
  });

  // Atividade real do utilizador (clique/tecla/scroll no frontend):
  // reseta o relógio do auto-lock. O middleware acima já bloqueou se
  // o limite de inatividade tinha passado, por isso isto nunca
  // desbloqueia uma sessão bloqueada.
  router.post('/activity', (req, res) => {
    if (req.session) auth.touchSession(req.session);
    return res.json({ locked: false });
  });

  router.post('/lock', (req, res) => {
    if (req.session) auth.lockSession(req.session);
    return res.json({ locked: true });
  });

  router.post('/unlock', pinLimiter, (req, res) => {
    const session = auth.sessionFromRequest(req);
    if (!session) return res.status(401).json({ error: 'Sessão necessária. Abre a app pelo launcher ou emparelha este dispositivo.' });
    if (!auth.verifyPin(req.body?.pin)) {
      return res.status(401).json({ error: 'PIN incorreto.' });
    }
    session.locked = false;
    // Unlock é prova de presença: renova também a janela step-up.
    auth.markReauthenticated(session);
    return res.json({ locked: false, reauthenticated_until: auth.reauthenticatedUntil(session) });
  });

  // Step-up: confirma o PIN e renova a janela de 5 min das operações
  // sensíveis, sem bloquear/desbloquear a sessão no processo.
  router.post('/reauthenticate', pinLimiter, (req, res) => {
    if (auth.disabled) return res.json({ reauthenticated: true, auth_disabled: true });
    const session = auth.sessionFromRequest(req);
    if (!session) return res.status(401).json({ error: 'Sessão necessária. Abre a app pelo launcher ou emparelha este dispositivo.' });
    const result = auth.reauthenticate(session, req.body?.pin);
    if (!result.ok && result.code === 'PIN_NOT_SET') {
      return res.status(403).json({ error: 'Define um PIN para confirmares operações sensíveis.', code: 'PIN_NOT_SET' });
    }
    if (!result.ok) return res.status(401).json({ error: 'PIN incorreto.', code: 'PIN_INVALID' });
    return res.json({
      reauthenticated: true,
      reauthenticated_until: result.reauthenticated_until,
      valid_for_seconds: result.valid_for_seconds
    });
  });

  // Criar o primeiro PIN é a exceção allowWhenPinNotSet; com PIN definido,
  // mudar exige janela fresca. PIN acabado de definir conta como prova.
  router.post('/pin', auth.requireRecentAuth({ allowWhenPinNotSet: true }), (req, res) => {
    try {
      auth.setPin(req.body?.pin, req.body?.auto_lock_minutes);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
    if (req.session) auth.markReauthenticated(req.session);
    return res.json({
      pin_set: true,
      auto_lock_minutes: auth.autoLockMinutes(),
      reauthenticated_until: auth.reauthenticatedUntil(req.session)
    });
  });

  // Acessos API por âmbito: só sessão reautenticada gere; o token em
  // claro só aparece na resposta de criação.
  router.get('/api-tokens', pinLimiter, recentAuth, (req, res) => res.json({ tokens: auth.apiTokens?.list() || [] }));
  router.post('/api-tokens', pinLimiter, recentAuth, (req, res, next) => {
    try { return res.status(201).json(auth.apiTokens.create(req.body || {})); } catch (e) { return next(e); }
  });
  router.delete('/api-tokens/:id', pinLimiter, recentAuth, (req, res) => {
    if (!auth.apiTokens?.revoke(req.params.id)) return res.status(404).json({ error: 'Acesso API não encontrado.' });
    return res.json({ revoked: true });
  });

  router.delete('/pin', recentAuth, (req, res) => {
    auth.removePin();
    return res.json({ pin_set: false });
  });

  return router;
}
