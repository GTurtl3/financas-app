// Imports
import crypto from 'node:crypto';

// Idempotência + mutex para operações pesadas/destrutivas (importação,
// restauro, mutações do Cofre). Uma só instância partilhada: estas
// operações excluem-se mutuamente, mesmo entre routers diferentes.
//
// Contrato:
// - Com header Idempotency-Key: repetir o mesmo pedido (mesma operação,
//   mesma sessão, mesmo conteúdo) devolve a resposta original sem
//   reexecutar; reutilizar a chave com conteúdo diferente é 409.
// - Sem chave: sem cache, mas o mutex continua a valer — um segundo
//   pedido concorrente recebe 409 em vez de executar em paralelo.
// - Só respostas 2xx são guardadas. Erros libertam a chave: corrigir e
//   repetir com a mesma chave reexecuta.
// - cache:false mantém mutex/chave em curso mas nunca guarda a resposta
//   (ex.: export em claro e Recovery Key do prepare não ficam em RAM).

const DEFAULT_TTL_MS = 30 * 60 * 1000;
const DEFAULT_MAX_ENTRIES = 100;
const MAX_KEY_LENGTH = 200;

// --- Helpers ---
function stableStringify(value, depth = 0) {
  if (depth > 32) return '"[depth]"';
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((v) => stableStringify(v, depth + 1)).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k], depth + 1)}`).join(',')}}`;
}

// Impressão do pedido: corpo JSON/form + ficheiros (nome, tamanho, hash).
// Só o hash é guardado — passphrases do corpo nunca ficam em claro.
function requestFingerprint(req) {
  const hash = crypto.createHash('sha256');
  hash.update(stableStringify(req.body || {}));
  const files = [];
  if (req.file) files.push(req.file);
  if (Array.isArray(req.files)) files.push(...req.files);
  else if (req.files && typeof req.files === 'object') {
    for (const list of Object.values(req.files)) if (Array.isArray(list)) files.push(...list);
  }
  for (const file of files) {
    hash.update(`\n${file.fieldname || ''}:${file.originalname || ''}:${file.buffer?.length || 0}:`);
    if (file.buffer) hash.update(crypto.createHash('sha256').update(file.buffer).digest());
  }
  return hash.digest('hex');
}

function conflict(res, code, message) {
  return res.status(409).json({ error: message, code });
}

// --- Public API ---
export function createIdempotency({ ttlMs = DEFAULT_TTL_MS, maxEntries = DEFAULT_MAX_ENTRIES, now = () => Date.now() } = {}) {
  const completed = new Map(); // cacheKey -> { fingerprint, status, contentType, body, expiresAt }
  const inFlightKeys = new Set(); // cacheKey em execução
  let mutexHolder = null; // scope da operação em execução (uma de cada vez)

  function prune() {
    for (const [key, entry] of completed) if (entry.expiresAt <= now()) completed.delete(key);
    while (completed.size > maxEntries) completed.delete(completed.keys().next().value);
    let bytes = 0; for (const e of completed.values()) bytes += Buffer.byteLength(String(e.body || ''));
    while (bytes > 10 * 1024 * 1024 && completed.size) { const k = completed.keys().next().value; bytes -= Buffer.byteLength(String(completed.get(k).body || '')); completed.delete(k); }
  }

  function middleware(scope, { cache = true } = {}) {
    return function idempotencyMiddleware(req, res, next) {
      const rawKey = req.headers['idempotency-key'];
      const key = rawKey === undefined ? null : String(rawKey).trim();
      if (key !== null && (!key || key.length > MAX_KEY_LENGTH || /[^\x21-\x7e]/.test(key))) {
        return res.status(400).json({
          error: 'Header Idempotency-Key inválido.',
          code: 'IDEMPOTENCY_KEY_INVALID'
        });
      }
      // A resposta guardada pertence à sessão que a produziu: outra sessão
      // com a mesma chave não recebe o replay de outrem.
      const actor = req.session?.id || (req.apiAccess ? `token:${req.apiAccess.id}` : req.apiAccessInvalid ? 'invalid' : 'local');
      const cacheKey = key ? `${scope}\n${actor}\n${key}` : null;
      const fingerprint = key ? requestFingerprint(req) : null;

      prune();
      if (cacheKey && cache) {
        const hit = completed.get(cacheKey);
        if (hit) {
          if (hit.fingerprint !== fingerprint) {
            return conflict(res, 'IDEMPOTENCY_KEY_REUSED',
              'Esta Idempotency-Key já foi usada com um pedido diferente. Gera uma chave nova.');
          }
          res.setHeader('Idempotency-Replayed', 'true');
          if (hit.contentType) res.setHeader('Content-Type', hit.contentType);
          return res.status(hit.status).send(hit.body);
        }
      }
      if (cacheKey && inFlightKeys.has(cacheKey)) {
        return conflict(res, 'IDEMPOTENCY_IN_PROGRESS',
          'Este pedido já está a ser executado. Aguarda a resposta antes de repetir.');
      }
      if (mutexHolder !== null) {
        return conflict(res, 'OPERATION_IN_PROGRESS',
          'Outra operação de importação, restauro ou Cofre está em curso. Aguarda e tenta outra vez.');
      }

      mutexHolder = scope;
      if (cacheKey) inFlightKeys.add(cacheKey);
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        if (mutexHolder === scope) mutexHolder = null;
        if (cacheKey) inFlightKeys.delete(cacheKey);
      };

      // Capturar a resposta sem a alterar: json/send/end passam uma vez
      // pelo registo; só 2xx com cache ligado fica guardado para replay.
      let captured = null;
      const originalJson = res.json.bind(res);
      const originalSend = res.send.bind(res);
      res.json = (body) => {
        if (!captured) captured = { body: JSON.stringify(body ?? null), contentType: 'application/json; charset=utf-8' };
        return originalJson(body);
      };
      res.send = (body) => {
        if (!captured && (typeof body === 'string' || Buffer.isBuffer(body))) {
          captured = { body, contentType: res.getHeader('Content-Type') || null };
        }
        return originalSend(body);
      };
      // Finalizar quando o handler termina a resposta (end/finish), não
      // no close do socket: um cliente que desliga a meio não pode
      // libertar o mutex com a operação ainda a correr no servidor.
      let finalized = false;
      const finalize = () => {
        if (finalized) return;
        finalized = true;
        if (cache && cacheKey && captured && res.statusCode >= 200 && res.statusCode < 300) {
          completed.set(cacheKey, {
            fingerprint,
            status: res.statusCode,
            contentType: captured.contentType,
            body: captured.body,
            expiresAt: now() + ttlMs
          });
          prune();
        }
        release();
      };
      const originalEnd = res.end.bind(res);
      res.end = (...args) => {
        const result = originalEnd(...args);
        finalize();
        return result;
      };
      res.on('finish', finalize);
      return next();
    };
  }

  return { middleware };
}

// Instância única da app: importação, restauro e Cofre partilham o mutex.
export const sensitiveOperations = createIdempotency();
