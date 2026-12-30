// Acessos API por âmbito para agentes/scripts. O token em claro
// (prefixo fin_) só aparece uma vez na criação; em disco fica apenas
// o hash SHA-256 em api-tokens.json 0600 junto à BD.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const API_SCOPES = ['read', 'write', 'admin'];
const MAX_TOKENS = 50;
const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
function restrict(p, mode) { try { fs.chmodSync(p, mode); } catch { /* Windows */ } }

// Agregados que um token read pode ver em /api/v1 (nunca movimentos crus,
// exports CSV, pessoas ou contas detalhadas).
const READ_AGGREGATES = [
  /^\/v1\/health$/, /^\/v1\/modules$/, /^\/v1\/openapi\.json$/,
  /^\/v1\/stats\/(dashboard|overview|periods)$/,
  /^\/v1\/net-worth\/(summary|snapshots)$/,
  /^\/v1\/insights(\/annual)?$/,
  /^\/v1\/reports\/(monthly|annual|irs|subscriptions-cost)$/
];
// write nunca toca nestas áreas, mesmo com POST/PUT/PATCH.
const WRITE_FORBIDDEN = /^\/(v1\/)?(auth|vault|security|backup|imports|audit)(\/|$)/;
const WRITE_FORBIDDEN_SUFFIX = /\.csv$/i;
// Campos detalhados removidos das respostas read (só agregados).
const READ_PRIVATE_KEYS = new Set(['accounts','recent_transactions','people_breakdown','person_costs','top_expenses','items','subscriptions','description','person_name','account_name','top_profiles','top_profiles_by_currency','by_profile','by_profile_by_currency','by_account','price_rises']);
export function sanitizeReadAggregate(value){
 if(Array.isArray(value)) return value.map(sanitizeReadAggregate);
 if(!value||typeof value!=='object') return value;
 return Object.fromEntries(Object.entries(value).filter(([k])=>!READ_PRIVATE_KEYS.has(k)).map(([k,v])=>[k,sanitizeReadAggregate(v)]));
}

export function authorizeApiAccess(access, method, reqPath) {
  if (!access) return true; // sessão humana / AUTH_DISABLED
  const scope = access.scope;
  if (scope === 'admin') return true; // step-up continua a exigir sessão
  if (scope === 'read') {
    return ['GET', 'HEAD'].includes(method) && READ_AGGREGATES.some((r) => r.test(reqPath));
  }
  if (scope === 'write') {
    if (WRITE_FORBIDDEN.test(reqPath) || WRITE_FORBIDDEN_SUFFIX.test(reqPath)) return false;
    if (method === 'DELETE') return false;
    if (['GET', 'HEAD'].includes(method)) return true;
    return ['POST', 'PUT', 'PATCH'].includes(method);
  }
  return false;
}

export function createApiTokens({ databasePath, now = () => Date.now() } = {}) {
  const filePath = databasePath ? path.join(path.dirname(databasePath), 'api-tokens.json') : null;
  let tokens = load();
  const hits = new Map(); // rate limit por token (ou IP em inválidos)
  const usagePath = databasePath ? path.join(path.dirname(databasePath), 'api-usage.log') : null;

  function load() {
    if (!filePath || !fs.existsSync(filePath)) return [];
    restrict(path.dirname(filePath), 0o700); restrict(filePath, 0o600);
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.tokens)) return [];
      return parsed.tokens.filter((t) => t && /^[a-f0-9]{64}$/.test(t.tokenHash || '')
        && API_SCOPES.includes(t.scope) && typeof t.id === 'string');
    } catch { return []; } // corrompido: nenhum token aceite (fail-closed)
  }
  function save() {
    if (!filePath) return;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    restrict(path.dirname(filePath), 0o700);
    const staging = `${filePath}.tmp-${crypto.randomUUID()}`;
    fs.writeFileSync(staging, JSON.stringify({ version: 1, tokens }), { mode: 0o600 });
    restrict(staging, 0o600);
    fs.renameSync(staging, filePath);
    restrict(filePath, 0o600);
  }
  const publicView = (t) => ({
    id: t.id, label: t.label, scope: t.scope,
    created_at: new Date(t.createdAt).toISOString(),
    expires_at: t.expiresAt ? new Date(t.expiresAt).toISOString() : null,
    last_used_at: t.lastUsedAt ? new Date(t.lastUsedAt).toISOString() : null
  });

  function bearer(req) {
    const header = String(req.headers.authorization || '');
    const match = /^Bearer\s+(.+)$/i.exec(header);
    return match ? match[1].trim() : '';
  }
  // Devolve {id,label,scope} se válido, null se não é token fin_,
  // false se é fin_ mas inválido/expirado.
  function verify(req) {
    const token = bearer(req);
    if (!token.startsWith('fin_')) return null;
    const hash = sha256(token);
    const entry = tokens.find((t) => crypto.timingSafeEqual(Buffer.from(t.tokenHash), Buffer.from(hash)));
    if (!entry || (entry.expiresAt && entry.expiresAt <= now())) return false;
    entry.lastUsedAt = now();
    try { save(); } catch { /* uso continua; persistência best-effort */ }
    return { id: entry.id, label: entry.label, scope: entry.scope };
  }
  function rateLimited(key, max, windowMs) {
    const entry = hits.get(key);
    if (!entry || now() >= entry.resetAt) {
      hits.set(key, { count: 1, resetAt: now() + windowMs });
      if (hits.size > 1000) for (const [k, v] of hits) if (now() >= v.resetAt) hits.delete(k);
      return false;
    }
    entry.count += 1;
    return entry.count > max;
  }
  // Middleware de autorização+rate-limit; corre depois do requireAuth,
  // que já validou o token e pôs req.apiAccess (ou marcou inválido).
  function middleware(req, res, next) {
    if (req.apiAccessInvalid) {
      if (rateLimited(`invalid:${req.ip || 'local'}`, 20, 15 * 60 * 1000)) {
        return res.status(429).json({ error: 'Demasiados pedidos. Aguarda um momento e tenta outra vez.' });
      }
      return res.status(401).json({ error: 'Token API inválido ou expirado.', code: 'API_TOKEN_INVALID' });
    }
    if (!req.apiAccess) return next();
    const max = req.apiAccess.scope === 'read' ? 120 : 60;
    if (rateLimited(`token:${req.apiAccess.id}`, max, 60 * 1000)) {
      res.setHeader('Retry-After', '60');
      return res.status(429).json({ error: 'Limite de pedidos do token atingido. Aguarda um minuto.' });
    }
    // Registo de uso (sem token): quem, âmbito, rota e resultado.
    res.on('finish', () => {
      if (!usagePath) return;
      try {
        try { if (fs.statSync(usagePath).size > 5*1024*1024) fs.renameSync(usagePath, `${usagePath}.1`); } catch { /* ainda não existe */ }
        fs.appendFileSync(usagePath, `${JSON.stringify({ ts: new Date(now()).toISOString(), token_id: req.apiAccess.id, label: String(req.apiAccess.label).replace(/[^\w .@-]/g, ''), scope: req.apiAccess.scope, method: req.method, path: String(req.path).replace(/[^\w/.-]/g, ''), status: res.statusCode })}\n`, { mode: 0o600 });
        restrict(usagePath, 0o600);
      } catch { /* log best-effort */ }
    });
    if (req.apiAccess.scope === 'read') { const originalJson=res.json.bind(res); res.json=(body)=>originalJson(sanitizeReadAggregate(body)); }
    if (!authorizeApiAccess(req.apiAccess, req.method, req.path)) {
      return res.status(403).json({
        error: `O âmbito "${req.apiAccess.scope}" não permite esta operação.`,
        code: 'API_SCOPE_FORBIDDEN', scope: req.apiAccess.scope
      });
    }
    return next();
  }

  return {
    verify, middleware,
    list: () => tokens.map(publicView),
    create({ label, scope, expires_days: expiresDays } = {}) {
      const cleanLabel = String(label || '').trim().slice(0, 80);
      if (!cleanLabel) throw Object.assign(new Error('Dá um nome ao acesso (ex.: agente local).'), { status: 400 });
      if (!API_SCOPES.includes(scope)) throw Object.assign(new Error('Âmbito inválido: usa read, write ou admin.'), { status: 400 });
      const days = expiresDays === undefined || expiresDays === null || expiresDays === '' ? null : Number(expiresDays);
      if (days !== null && (!Number.isInteger(days) || days < 1 || days > 365)) {
        throw Object.assign(new Error('A validade deve ser entre 1 e 365 dias.'), { status: 400 });
      }
      tokens = tokens.filter((t) => !t.expiresAt || t.expiresAt > now());
      if (tokens.length >= MAX_TOKENS) throw Object.assign(new Error('Limite de acessos API atingido. Revoga um antigo.'), { status: 400 });
      const token = `fin_${crypto.randomBytes(32).toString('base64url')}`;
      const entry = {
        id: crypto.randomUUID(), label: cleanLabel, scope,
        tokenHash: sha256(token), createdAt: now(),
        expiresAt: days ? now() + days * 24 * 60 * 60 * 1000 : null, lastUsedAt: null
      };
      tokens.push(entry);
      try { save(); } catch (e) { tokens.pop(); throw e; }
      return { ...publicView(entry), token }; // token só nesta resposta
    },
    revokeAll() { tokens = []; save(); },
    revoke(id) {
      const before = tokens.length;
      tokens = tokens.filter((t) => t.id !== id);
      if (tokens.length === before) return false;
      save();
      return true;
    }
  };
}
