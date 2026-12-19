// Imports
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Variables
export const SESSION_COOKIE = 'financas_session';
const BOOTSTRAP_TTL_MS = 60 * 1000;
const PAIRING_TTL_MS = 2 * 60 * 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
// Janela de reautenticação (step-up): operações sensíveis exigem prova
// recente de presença — bootstrap/pairing/unlock/PIN nos últimos 5 min.
export const REAUTH_WINDOW_MS = 5 * 60 * 1000;

// --- Helpers ---
function restrict(filePath, mode) {
  try { fs.chmodSync(filePath, mode); } catch { /* Windows ignora modos POSIX */ }
}
function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}
function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}
export function instanceSecretPath(databasePath) {
  return path.join(path.dirname(databasePath), 'instance.secret');
}
export function ensureInstanceSecret(databasePath) {
  const secretPath = instanceSecretPath(databasePath);
  if (fs.existsSync(secretPath)) {
    restrict(path.dirname(secretPath), 0o700);
    restrict(secretPath, 0o600);
    const existing = Buffer.from(fs.readFileSync(secretPath, 'utf-8').trim(), 'base64');
    if (existing.length === 32) return existing;
    throw new Error('instance.secret inválido.');
  }
  fs.mkdirSync(path.dirname(secretPath), { recursive: true });
  restrict(path.dirname(secretPath), 0o700);
  const secret = crypto.randomBytes(32);
  try {
    fs.writeFileSync(secretPath, `${secret.toString('base64')}\n`, { mode: 0o600, flag: 'wx' });
  } catch (error) {
    if (error.code === 'EEXIST') return ensureInstanceSecret(databasePath);
    throw error;
  }
  restrict(secretPath, 0o600);
  return secret;
}
export function readInstanceSecret(databasePath) {
  const secretPath = instanceSecretPath(databasePath);
  if (!fs.existsSync(secretPath)) return null;
  const secret = Buffer.from(fs.readFileSync(secretPath, 'utf-8').trim(), 'base64');
  return secret.length === 32 ? secret : null;
}
// Código bootstrap stateless: HMAC do segredo da instância, válido 60s.
// O launcher (que tem acesso ao disco/volume) gera-o; o servidor valida-o
// e marca-o como usado (uso único, em RAM).
export function createBootstrapCode(secret, now = Date.now()) {
  const exp = now + BOOTSTRAP_TTL_MS;
  const nonce = crypto.randomBytes(16).toString('base64url');
  const payload = `${exp}.${nonce}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

// --- Public API ---
export function createLocalAuth({ databasePath, secret, disabled = false, apiToken = '', now = () => Date.now() } = {}) {
  const instanceSecret = secret || (databasePath ? readInstanceSecret(databasePath) : null) || crypto.randomBytes(32);
  const sessions = new Map(); // tokenHash -> sessão
  const usedBootstrap = new Map(); // hash -> expiração
  const pairingCodes = new Map(); // codeHash -> expiração
  const settingsPath = databasePath ? path.join(path.dirname(databasePath), 'auth-settings.json') : null;

  function loadSettings() {
    if (!settingsPath || !fs.existsSync(settingsPath)) return {};
    try {
      const parsed = JSON.parse(fs.readFileSync(settingsPath, 'utf-8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('formato inválido');
      return parsed;
    } catch {
      throw new Error('auth-settings.json corrompido. O PIN não foi desativado; corrige ou remove o ficheiro manualmente.');
    }
  }
  function saveSettings(settings) {
    if (!settingsPath) return;
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
    restrict(path.dirname(settingsPath), 0o700);
    const staging = `${settingsPath}.tmp-${crypto.randomUUID()}`;
    fs.writeFileSync(staging, JSON.stringify(settings), { mode: 0o600 });
    restrict(staging, 0o600);
    fs.renameSync(staging, settingsPath);
    restrict(settingsPath, 0o600);
  }

  function verifyBootstrapCode(code) {
    const parts = String(code || '').split('.');
    if (parts.length !== 3) return false;
    const [expText, nonce, sig] = parts;
    const exp = Number(expText);
    if (!Number.isFinite(exp) || exp <= now() || exp - now() > BOOTSTRAP_TTL_MS + 5000) return false;
    const expected = crypto.createHmac('sha256', instanceSecret).update(`${expText}.${nonce}`).digest('base64url');
    if (!safeEqual(sig, expected)) return false;
    for (const [usedHash, usedExp] of usedBootstrap) if (usedExp <= now()) usedBootstrap.delete(usedHash);
    const hash = sha256(code);
    if (usedBootstrap.has(hash)) return false;
    usedBootstrap.set(hash, exp);
    return true;
  }

  function createSession(req, label) {
    const token = crypto.randomBytes(32).toString('base64url');
    const session = {
      id: crypto.randomUUID(),
      label: String(label || req?.headers?.['user-agent'] || 'Dispositivo').slice(0, 80),
      createdAt: now(),
      lastSeenAt: now(),
      // Bootstrap e pairing são prova de presença: a sessão nasce
      // reautenticada e a janela de 5 min conta daqui.
      reauthenticatedAt: now(),
      locked: false
    };
    sessions.set(sha256(token), session);
    return { token, session };
  }
  function sessionFromRequest(req) {
    const cookie = String(req.headers.cookie || '');
    const match = cookie.split(';').map((p) => p.trim()).find((p) => p.startsWith(`${SESSION_COOKIE}=`));
    if (!match) return null;
    const token = decodeURIComponent(match.slice(SESSION_COOKIE.length + 1));
    const session = sessions.get(sha256(token));
    if (!session) return null;
    if (now() - session.lastSeenAt > SESSION_TTL_MS) {
      sessions.delete(sha256(token));
      return null;
    }
    return session;
  }
  function setSessionCookie(req, res, token) {
    const secure = req.headers['x-forwarded-proto'] === 'https' || req.secure;
    res.setHeader('Set-Cookie',
      `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_MS / 1000}${secure ? '; Secure' : ''}`);
  }
  function clearSessionCookie(res) {
    res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
  }
  function hasValidApiToken(req) {
    if (!apiToken) return false;
    const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    return safeEqual(req.headers['x-api-token'] || bearer, apiToken);
  }
  function maybeAutoLock(session) {
    const settings = loadSettings();
    const minutes = Number(settings.autoLockMinutes) || 0;
    if (settings.pinHash && minutes > 0 && now() - session.lastSeenAt > minutes * 60 * 1000) {
      session.locked = true;
    }
  }

  // Middleware: tudo em /api exige sessão (ou API_TOKEN de máquina),
  // exceto health e os endpoints de entrada. Nunca isenta 127.0.0.1:
  // o Tailscale Serve encaminha para loopback.
  function requireAuth(req, res, next) {
    if (disabled || hasValidApiToken(req)) return next();
    const pathOnly = req.path;
    if (pathOnly === '/health' || pathOnly === '/auth/status' || pathOnly === '/auth/pair'
      || pathOnly === '/auth/unlock' || pathOnly === '/auth/logout') return next();
    const session = sessionFromRequest(req);
    if (!session) return res.status(401).json({ error: 'Sessão necessária. Abre a app pelo launcher ou emparelha este dispositivo.' });
    maybeAutoLock(session);
    if (session.locked) return res.status(423).json({ error: 'Sessão bloqueada. Introduz o PIN.' });
    session.lastSeenAt = now();
    req.session = session;
    return next();
  }

  function pinSet() {
    return Boolean(loadSettings().pinHash);
  }
  function markReauthenticated(session) {
    if (!session) return null;
    session.reauthenticatedAt = now();
    session.lastSeenAt = now();
    return session.reauthenticatedAt + REAUTH_WINDOW_MS;
  }
  // Estado step-up de uma sessão: 'ok' | 'REAUTH_REQUIRED' | 'PIN_NOT_SET'.
  function recentAuthState(session) {
    if (session && now() - (session.reauthenticatedAt || 0) <= REAUTH_WINDOW_MS) return 'ok';
    return pinSet() ? 'REAUTH_REQUIRED' : 'PIN_NOT_SET';
  }

  // Middleware step-up para operações humanas sensíveis (pairing, revogar
  // sessões, PIN, backup/restauro, Cofre). Decisões deliberadas:
  // - AUTH_DISABLED isenta: só é permitido em loopback (fail-closed no
  //   bind) e não há sessão nem PIN nesse modo.
  // - API_TOKEN de máquina NÃO contorna: sem sessão de dispositivo, a
  //   operação é recusada mesmo com token válido. O token continua a
  //   servir a API normal (agente/scripts); com sessão presente (browser
  //   atrás do proxy que injeta o token), vale a sessão.
  // - allowWhenPinNotSet só para criar o primeiro PIN: sem PIN não há
  //   forma de reautenticar, e é esse passo que cria o mecanismo. Com PIN
  //   definido, mudar/remover exige janela fresca como tudo o resto.
  function requireRecentAuth({ allowWhenPinNotSet = false } = {}) {
    return function requireRecentAuthMiddleware(req, res, next) {
      if (disabled) return next();
      const session = req.session || sessionFromRequest(req);
      if (!session) {
        if (hasValidApiToken(req)) {
          return res.status(403).json({
            error: 'Esta operação exige uma sessão do dispositivo reautenticada; o token de máquina não chega.',
            code: 'REAUTH_REQUIRED'
          });
        }
        return res.status(401).json({ error: 'Sessão necessária. Abre a app pelo launcher ou emparelha este dispositivo.' });
      }
      req.session = session;
      maybeAutoLock(session);
      if (session.locked) {
        return res.status(423).json({ error: 'Sessão bloqueada. Introduz o PIN.', code: 'SESSION_LOCKED' });
      }
      const state = recentAuthState(session);
      if (state === 'ok') return next();
      if (state === 'PIN_NOT_SET' && allowWhenPinNotSet) return next();
      if (state === 'PIN_NOT_SET') {
        return res.status(403).json({
          error: 'Define um PIN para confirmares operações sensíveis.',
          code: 'PIN_NOT_SET'
        });
      }
      return res.status(403).json({
        error: 'Confirma o PIN para continuares com esta operação sensível.',
        code: 'REAUTH_REQUIRED'
      });
    };
  }

  return {
    disabled,
    hasValidApiToken,
    requireAuth,
    requireRecentAuth,
    recentAuthState,
    markReauthenticated,
    reauthenticatedUntil(session) {
      if (!session?.reauthenticatedAt) return null;
      return new Date(session.reauthenticatedAt + REAUTH_WINDOW_MS).toISOString();
    },
    // POST /auth/reauthenticate: PIN certo renova a janela (e desbloqueia,
    // como o unlock — é a mesma prova de presença).
    reauthenticate(session, pin) {
      if (!pinSet()) return { ok: false, code: 'PIN_NOT_SET' };
      const settings = loadSettings();
      const hash = crypto.scryptSync(String(pin || ''), Buffer.from(settings.pinSalt, 'base64'), 32);
      if (!safeEqual(hash.toString('base64'), settings.pinHash)) return { ok: false, code: 'PIN_INVALID' };
      session.locked = false;
      const until = markReauthenticated(session);
      return { ok: true, reauthenticated_until: new Date(until).toISOString(), valid_for_seconds: REAUTH_WINDOW_MS / 1000 };
    },
    sessionFromRequest,
    setSessionCookie,
    clearSessionCookie,
    bootstrapCode: () => createBootstrapCode(instanceSecret, now()),
    redeemBootstrap(req, res, code) {
      if (!verifyBootstrapCode(code)) return false;
      const { token } = createSession(req, 'Este computador');
      setSessionCookie(req, res, token);
      return true;
    },
    issuePairingCode() {
      pairingCodes.clear();
      const code = crypto.randomBytes(4).toString('hex').toUpperCase();
      pairingCodes.set(sha256(code), now() + PAIRING_TTL_MS);
      return { code, expiresInSeconds: PAIRING_TTL_MS / 1000 };
    },
    redeemPairing(req, res, code) {
      const hash = sha256(String(code || '').trim().toUpperCase());
      const exp = pairingCodes.get(hash);
      if (!exp || exp <= now()) { pairingCodes.delete(hash); return false; }
      pairingCodes.delete(hash);
      const { token } = createSession(req);
      setSessionCookie(req, res, token);
      return true;
    },
    listSessions(current) {
      return [...sessions.values()].map((s) => ({
        id: s.id, label: s.label,
        created_at: new Date(s.createdAt).toISOString(),
        last_seen_at: new Date(s.lastSeenAt).toISOString(),
        current: current?.id === s.id, locked: s.locked
      }));
    },
    revokeSession(id) {
      for (const [hash, session] of sessions) {
        if (session.id === id) { sessions.delete(hash); return true; }
      }
      return false;
    },
    logout(req, res) {
      const session = sessionFromRequest(req);
      if (session) {
        for (const [hash, s] of sessions) if (s.id === session.id) sessions.delete(hash);
      }
      clearSessionCookie(res);
    },
    pinSet,
    setPin(pin, autoLockMinutes) {
      if (!/^\d{4,8}$/.test(String(pin || ''))) throw new Error('O PIN deve ter 4 a 8 dígitos.');
      const salt = crypto.randomBytes(16);
      const hash = crypto.scryptSync(String(pin), salt, 32);
      saveSettings({
        pinSalt: salt.toString('base64'),
        pinHash: hash.toString('base64'),
        autoLockMinutes: Math.min(1440, Math.max(0, Number(autoLockMinutes) || 0))
      });
    },
    removePin() { saveSettings({}); },
    verifyPin(pin) {
      const settings = loadSettings();
      if (!settings.pinHash) return false;
      const hash = crypto.scryptSync(String(pin || ''), Buffer.from(settings.pinSalt, 'base64'), 32);
      return safeEqual(hash.toString('base64'), settings.pinHash);
    },
    autoLockMinutes: () => Number(loadSettings().autoLockMinutes) || 0
  };
}
