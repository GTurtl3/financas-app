// Imports
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Variables
export const SESSION_COOKIE = 'financas_session';
const BOOTSTRAP_TTL_MS = 60 * 1000;
const PAIRING_TTL_MS = 2 * 60 * 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 50;
const PERSIST_LAST_SEEN_MS = 60 * 1000;
// Janela de reautenticação (step-up): operações sensíveis exigem prova
// recente de presença — bootstrap/pairing/unlock/PIN nos últimos 5 min.
export const REAUTH_WINDOW_MS = 5 * 60 * 1000;
// PIN tem pouca entropia (4-8 dígitos): scrypt forte torna o brute-force
// offline caro se auth-settings.json vazar. Parâmetros guardados junto
// do hash; hashes antigos (defaults Node) são atualizados no 1.º uso.
const PIN_SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
function hashPin(pin, salt, params) {
  // params undefined = hash antigo com os defaults do Node.
  return params
    ? crypto.scryptSync(String(pin), salt, 32, params)
    : crypto.scryptSync(String(pin), salt, 32);
}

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
export function createLocalAuth({ databasePath, secret, disabled = false, apiToken = '', apiTokens = null, now = () => Date.now() } = {}) {
  let instanceSecret = secret || (databasePath ? readInstanceSecret(databasePath) : null) || crypto.randomBytes(32);
  const sessions = new Map(); // tokenHash -> sessão
  const usedBootstrap = new Map(); // hash -> expiração
  const pairingCodes = new Map(); // codeHash -> expiração
  const settingsPath = databasePath ? path.join(path.dirname(databasePath), 'auth-settings.json') : null;
  const sessionsPath = databasePath ? path.join(path.dirname(databasePath), 'auth-sessions.json') : null;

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

  // Sessões persistentes: só o hash SHA-256 do token (256 bits aleatórios)
  // vai para disco, em auth-sessions.json 0600 junto à BD. Assim reiniciar
  // PC/app não pede novo emparelhamento. Expiração absoluta de 30 dias
  // desde a criação (igual ao Max-Age do cookie); revogar/logout apaga do
  // ficheiro. A janela de reautenticação NÃO persiste: após restart,
  // operações sensíveis voltam a exigir PIN/bootstrap recente.
  function saveSessions() {
    if (!sessionsPath) return;
    fs.mkdirSync(path.dirname(sessionsPath), { recursive: true });
    restrict(path.dirname(sessionsPath), 0o700);
    const payload = JSON.stringify({
      version: 1,
      sessions: [...sessions.entries()].map(([tokenHash, session]) => ({
        tokenHash,
        id: session.id,
        label: session.label,
        createdAt: session.createdAt,
        lastSeenAt: session.lastSeenAt,
        expiresAt: session.expiresAt,
        locked: session.locked
      }))
    });
    const staging = `${sessionsPath}.tmp-${crypto.randomUUID()}`;
    const fd = fs.openSync(staging, 'w', 0o600);
    try {
      fs.writeFileSync(fd, payload);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    restrict(staging, 0o600);
    fs.renameSync(staging, sessionsPath);
    restrict(sessionsPath, 0o600);
    for (const session of sessions.values()) session.persistedLastSeenAt = session.lastSeenAt;
  }
  function saveSessionsBestEffort() {
    try { saveSessions(); } catch { /* RAM continua; restart falha para o lado seguro */ }
  }
  function pruneExpiredSessions() {
    let changed = false;
    for (const [hash, session] of sessions) {
      if (session.expiresAt <= now()) { sessions.delete(hash); changed = true; }
    }
    return changed;
  }
  function loadSessions() {
    if (!sessionsPath || !fs.existsSync(sessionsPath)) return;
    restrict(path.dirname(sessionsPath), 0o700);
    restrict(sessionsPath, 0o600);
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(sessionsPath, 'utf-8'));
    } catch {
      return; // corrompido: nenhuma sessão é aceite (fail-closed), sem brickar a app
    }
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.sessions)) return;
    const pinConfigured = Boolean(loadSettings().pinHash);
    const seenIds = new Set();
    const candidates = [];
    for (const entry of parsed.sessions) {
      const valid = entry && typeof entry === 'object'
        && /^[a-f0-9]{64}$/.test(String(entry.tokenHash || ''))
        && typeof entry.id === 'string' && entry.id.length > 0 && entry.id.length <= 100
        && !seenIds.has(entry.id)
        && Number.isFinite(entry.createdAt) && Number.isFinite(entry.lastSeenAt)
        && Number.isFinite(entry.expiresAt)
        && entry.createdAt <= now() + 5 * 60 * 1000
        && entry.lastSeenAt >= entry.createdAt
        && entry.expiresAt > now()
        && entry.expiresAt - entry.createdAt <= SESSION_TTL_MS;
      if (!valid) continue;
      seenIds.add(entry.id);
      candidates.push(entry);
    }
    candidates.sort((a, b) => b.createdAt - a.createdAt);
    for (const entry of candidates.slice(0, MAX_SESSIONS)) {
      sessions.set(entry.tokenHash, {
        id: entry.id,
        label: String(entry.label || 'Dispositivo').slice(0, 80),
        createdAt: entry.createdAt,
        lastSeenAt: entry.lastSeenAt,
        expiresAt: entry.expiresAt,
        reauthenticatedAt: 0,
        // Sem PIN, locked persistido não pode prender a sessão para sempre.
        locked: pinConfigured && entry.locked === true,
        persistedLastSeenAt: entry.lastSeenAt
      });
    }
    if (candidates.length !== parsed.sessions.length) saveSessionsBestEffort();
  }
  loadSessions();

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
      expiresAt: now() + SESSION_TTL_MS,
      persistedLastSeenAt: now(),
      // Bootstrap e pairing são prova de presença: a sessão nasce
      // reautenticada e a janela de 5 min conta daqui.
      reauthenticatedAt: now(),
      locked: false
    };
    const hash = sha256(token);
    sessions.set(hash, session);
    pruneExpiredSessions();
    if (sessions.size > MAX_SESSIONS) {
      const oldest = [...sessions.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt);
      for (const [oldHash] of oldest.slice(0, sessions.size - MAX_SESSIONS)) sessions.delete(oldHash);
    }
    try {
      saveSessions();
    } catch (error) {
      sessions.delete(hash);
      throw error;
    }
    return { token, session };
  }
  function sessionFromRequest(req) {
    // Shells nativas não partilham cookie SameSite=Strict cross-origin:
    // usam o mesmo token de sessão em header próprio (hash no servidor).
    const headerToken = String(req.headers['x-session-token'] || '');
    const cookie = String(req.headers.cookie || '');
    const match = cookie.split(';').map((p) => p.trim()).find((p) => p.startsWith(`${SESSION_COOKIE}=`));
    if (!headerToken && !match) return null;
    let token = headerToken;
    if (!token) {
      try {
        token = decodeURIComponent(match.slice(SESSION_COOKIE.length + 1));
      } catch {
        // Cookie malformado (ex.: '%') é erro do cliente, não 500.
        const error = new Error('Cookie de sessão malformado.');
        error.status = 400;
        throw error;
      }
    }
    const session = sessions.get(sha256(token));
    if (!session) return null;
    if (session.expiresAt <= now()) {
      sessions.delete(sha256(token));
      saveSessionsBestEffort();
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
    if (settings.pinHash && minutes > 0 && !session.locked
      && now() - session.lastSeenAt > minutes * 60 * 1000) {
      session.locked = true;
      saveSessionsBestEffort();
    }
  }

  // Middleware: tudo em /api exige sessão (ou API_TOKEN de máquina),
  // exceto health e os endpoints de entrada. Nunca isenta 127.0.0.1:
  // o Tailscale Serve encaminha para loopback.
  function requireAuth(req, res, next) {
    if (disabled) return next();
    // Token por âmbito (fin_…): válido entra com req.apiAccess e o
    // middleware de âmbitos decide; inválido é marcado para 401+limite.
    const scoped = apiTokens?.verify(req);
    if (scoped) { req.apiAccess = scoped; return next(); }
    if (scoped === false) { req.apiAccessInvalid = true; return next(); }
    if (hasValidApiToken(req)) { req.apiAccess = { id: 'legacy', label: 'API_TOKEN', scope: 'admin' }; return next(); }
    const pathOnly = req.path;
    if (pathOnly === '/health' || pathOnly === '/auth/status' || pathOnly === '/auth/pair'
      || pathOnly === '/auth/unlock' || pathOnly === '/auth/logout') return next();
    const session = sessionFromRequest(req);
    if (!session) return res.status(401).json({ error: 'Sessão necessária. Abre a app pelo launcher ou emparelha este dispositivo.' });
    maybeAutoLock(session);
    if (session.locked) return res.status(423).json({ error: 'Sessão bloqueada. Introduz o PIN.', code: 'SESSION_LOCKED' });
    touchSession(session);
    req.session = session;
    return next();
  }

  function touchSession(session) {
    session.lastSeenAt = now();
    if (now() - (session.persistedLastSeenAt || 0) >= PERSIST_LAST_SEEN_MS) {
      saveSessionsBestEffort();
    }
  }
  function pinSet() {
    return Boolean(loadSettings().pinHash);
  }
  function verifyPinValue(pin) {
    const settings = loadSettings();
    if (!settings.pinHash || !settings.pinSalt) return false;
    const stored = settings.pinScrypt;
    const params = stored && Number(stored.N) > 0
      ? { N: Number(stored.N), r: Number(stored.r) || 8, p: Number(stored.p) || 1, maxmem: 64 * 1024 * 1024 }
      : undefined; // hash antigo: defaults do Node
    let hash;
    try {
      hash = hashPin(pin || '', Buffer.from(settings.pinSalt, 'base64'), params);
    } catch {
      return false;
    }
    if (!safeEqual(hash.toString('base64'), settings.pinHash)) return false;
    if (!stored) {
      const salt = crypto.randomBytes(16);
      saveSettings({
        ...settings,
        pinSalt: salt.toString('base64'),
        pinHash: hashPin(pin, salt, PIN_SCRYPT).toString('base64'),
        pinScrypt: { N: PIN_SCRYPT.N, r: PIN_SCRYPT.r, p: PIN_SCRYPT.p }
      });
    }
    return true;
  }
  function markReauthenticated(session) {
    if (!session) return null;
    session.reauthenticatedAt = now();
    session.lastSeenAt = now();
    saveSessionsBestEffort();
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
        if (hasValidApiToken(req) || req.apiAccess || apiTokens?.verify(req)) {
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

  // PIN fresco neste pedido, sem janela de 5 min: para apagar a BD o
  // PIN é pedido sempre, mesmo que a sessão tenha acabado de
  // reautenticar para outra operação. O PIN vem no corpo, é verificado
  // aqui e removido do corpo antes de qualquer serviço o ver.
  function requireFreshPin() {
    return function requireFreshPinMiddleware(req, res, next) {
      if (disabled) return next();
      const session = req.session || sessionFromRequest(req);
      if (!session) {
        if (hasValidApiToken(req) || req.apiAccess || apiTokens?.verify(req)) {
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
      if (!pinSet()) {
        return res.status(403).json({
          error: 'Define um PIN para confirmares operações sensíveis.',
          code: 'PIN_NOT_SET'
        });
      }
      const pin = req.body?.pin;
      if (req.body) delete req.body.pin;
      if (!pin || !verifyPinValue(pin)) {
        return res.status(401).json({ error: 'PIN incorreto.', code: 'PIN_INVALID' });
      }
      session.lastSeenAt = now();
      return next();
    };
  }

  return {
    disabled,
    apiTokens,
    hasValidApiToken,
    requireAuth,
    requireRecentAuth,
    requireFreshPin,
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
      if (!verifyPinValue(pin)) return { ok: false, code: 'PIN_INVALID' };
      session.locked = false;
      const until = markReauthenticated(session);
      return { ok: true, reauthenticated_until: new Date(until).toISOString(), valid_for_seconds: REAUTH_WINDOW_MS / 1000 };
    },
    sessionFromRequest,
    // O /auth/status chama isto para o ecrã de bloqueio aparecer mesmo
    // sem outro pedido à API; não atualiza lastSeenAt, por isso a
    // verificação periódica do frontend não mantém a sessão viva.
    maybeAutoLock,
    touchSession,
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
      return req.headers['x-financas-client'] === 'native' ? token : true;
    },
    listSessions(current) {
      if (pruneExpiredSessions()) saveSessionsBestEffort();
      return [...sessions.values()].map((s) => ({
        id: s.id, label: s.label,
        created_at: new Date(s.createdAt).toISOString(),
        last_seen_at: new Date(s.lastSeenAt).toISOString(),
        expires_at: new Date(s.expiresAt).toISOString(),
        current: current?.id === s.id, locked: s.locked
      }));
    },
    revokeSession(id) {
      for (const [hash, session] of sessions) {
        if (session.id === id) {
          sessions.delete(hash);
          try {
            saveSessions();
          } catch (error) {
            sessions.set(hash, session);
            throw error;
          }
          return true;
        }
      }
      return false;
    },
    lockSession(session) {
      if (!session) return;
      const wasLocked = session.locked;
      session.locked = true;
      try {
        saveSessions();
      } catch (error) {
        session.locked = wasLocked;
        throw error;
      }
    },
    logout(req, res) {
      const session = sessionFromRequest(req);
      if (session) {
        const removed = [];
        for (const [hash, s] of sessions) {
          if (s.id === session.id) { sessions.delete(hash); removed.push([hash, s]); }
        }
        try {
          saveSessions();
        } catch (error) {
          for (const [hash, s] of removed) sessions.set(hash, s);
          throw error;
        }
      }
      clearSessionCookie(res);
    },
    pinSet,
    setPin(pin, autoLockMinutes) {
      const minutes = Math.min(1440, Math.max(0, Number(autoLockMinutes) || 0));
      // PIN vazio com PIN já definido = mudar só o tempo de bloqueio,
      // mantendo o PIN atual. Sem PIN definido, continua obrigatório.
      if (!String(pin || '')) {
        const settings = loadSettings();
        if (!settings.pinHash) throw new Error('O PIN deve ter 4 a 8 dígitos.');
        saveSettings({ ...settings, autoLockMinutes: minutes });
        return;
      }
      if (!/^\d{4,8}$/.test(String(pin))) throw new Error('O PIN deve ter 4 a 8 dígitos.');
      const salt = crypto.randomBytes(16);
      saveSettings({
        pinSalt: salt.toString('base64'),
        pinHash: hashPin(pin, salt, PIN_SCRYPT).toString('base64'),
        pinScrypt: { N: PIN_SCRYPT.N, r: PIN_SCRYPT.r, p: PIN_SCRYPT.p },
        autoLockMinutes: minutes
      });
    },
    removePin() {
      saveSettings({});
      // Sem PIN, uma sessão bloqueada nunca conseguiria desbloquear.
      for (const session of sessions.values()) session.locked = false;
      saveSessionsBestEffort();
    },
    verifyPin: verifyPinValue,
    clearAllSessions() {
      sessions.clear();
      pairingCodes.clear();
      usedBootstrap.clear();
      if (sessionsPath) { try { fs.unlinkSync(sessionsPath); } catch { /* já removido */ } }
    },
    rotateInstanceSecret() {
      instanceSecret = crypto.randomBytes(32);
      usedBootstrap.clear();
      if (databasePath) {
        const secretPath = instanceSecretPath(databasePath);
        fs.mkdirSync(path.dirname(secretPath), { recursive: true });
        restrict(path.dirname(secretPath), 0o700);
        const staging = `${secretPath}.tmp-${crypto.randomUUID()}`;
        fs.writeFileSync(staging, `${instanceSecret.toString('base64')}\n`, { mode: 0o600 });
        restrict(staging, 0o600);
        fs.renameSync(staging, secretPath);
        restrict(secretPath, 0o600);
      }
    },
    autoLockMinutes: () => Number(loadSettings().autoLockMinutes) || 0
  };
}
