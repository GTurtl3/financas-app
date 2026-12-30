// Guarda de empacotamento: allowlist de cópia + denylist + scan final do bundle.
// Objetivo: um bundle distribuível (zip Windows) nunca pode conter segredos nem
// dados pessoais — .env, BD SQLite/WAL/SHM, backups, backup.key, instance.secret,
// auth-settings.json, auth-sessions.json, Cofre (.vault/.pre-vault.bak), Kit de Recuperação ou extratos.
// Fail-closed: o que não está na allowlist não entra; o scan final falha (e o
// chamador apaga o bundle) se algo proibido tiver entrado na mesma.
import fs from 'node:fs';
import path from 'node:path';

// --- Denylist (qualquer profundidade, case-insensitive) ---

// Pastas de dados/runtime. data/backups/uploads são absolutos em qualquer
// profundidade. imports/ também, exceto código-fonte em src/**/imports/
// (nome de código provado no repo: frontend/src/components/imports/);
// mesmo aí, extratos/segredos continuam bloqueados por nome/extensão abaixo.
// Se uma dependência futura trouxer uma pasta destas, o packaging falha e um
// humano revê — é esse o objetivo (fail-closed).
const FORBIDDEN_SEGMENTS = new Set(['data', 'backups', 'uploads', 'imports']);

const FORBIDDEN_BASENAMES = new Set([
  'backup.key',
  'instance.secret',
  'auth-settings.json',
  'auth-sessions.json',
  'financas-kit-recuperacao.json',
  'api-tokens.json'
]);

// Sufixos proibidos. Inclui formatos de extrato aceites pela app
// (csv/tsv/xls/xlsx/ofx/qfx/qif/mt940/sta/pdf) e arquivos (backup zipado).
// .txt fica de fora: LICENSE.txt/LEIA-ME.txt são legítimos; extratos .txt só
// entrariam via pastas de dados (segmento proibido) e a allowlist não copia .txt.
const FORBIDDEN_SUFFIXES = [
  '.sqlite', '.sqlite3', '.sqlite-wal', '.sqlite-shm', '.sqlite-journal',
  '.db', '.db-wal', '.db-shm', '.db-journal',
  '.sqlite.enc', '.enc', '.vault', '.vault.prev', '.pre-vault.bak', '.bak',
  '.key', '.pem', '.p12', '.pfx',
  '.csv', '.tsv', '.xls', '.xlsx', '.ofx', '.qfx', '.qif', '.mt940', '.sta', '.pdf',
  '.zip', '.7z', '.tar', '.tar.gz', '.tgz'
];

// dirs: segmentos de pasta do caminho (sem o nome do ficheiro).
function forbiddenSegmentReason(dirs) {
  for (let i = 0; i < dirs.length; i += 1) {
    const segment = dirs[i].toLowerCase();
    if (!FORBIDDEN_SEGMENTS.has(segment)) continue;
    const isSourceImports = segment === 'imports'
      && dirs.slice(0, i).some((part) => part.toLowerCase() === 'src');
    if (!isSourceImports) return `pasta de dados "${dirs[i]}/"`;
  }
  return null;
}

export function forbiddenReason(relPath) {
  const rel = String(relPath).split(path.sep).join('/');
  const segments = rel.split('/').filter(Boolean);
  const base = (segments[segments.length - 1] || '').toLowerCase();
  const segmentReason = forbiddenSegmentReason(segments.slice(0, -1));
  if (segmentReason) return segmentReason;
  // .env e .env.* sem exceção: nem .env.example pertence a um bundle.
  if (base === '.env' || base.startsWith('.env.')) return 'ficheiro .env';
  if (FORBIDDEN_BASENAMES.has(base)) return `segredo "${base}"`;
  if (base.startsWith('backup.key.') || base.startsWith('api-usage.log') || base.includes('.tmp-')) return 'ficheiro runtime sensível';
  if (base.startsWith('id_rsa') || base.startsWith('id_ed25519')) return 'chave SSH';
  for (const suffix of FORBIDDEN_SUFFIXES) {
    if (base.endsWith(suffix)) return `extensão proibida "${suffix}"`;
  }
  return null;
}

// --- Allowlist de cópia ---

// Backend: só o que o runtime precisa. node_modules entra inteiro (menos .bin,
// que são shims/symlinks de dev), mas continua sujeito à denylist.
const BACKEND_TOP_FILES = new Set(['server.js', 'package.json', 'package-lock.json']);
const BACKEND_SRC_EXTS = new Set(['.js', '.mjs', '.cjs', '.json', '.sql']);

export function isAllowedBackendRel(relPath) {
  const rel = String(relPath).split(path.sep).join('/');
  if (BACKEND_TOP_FILES.has(rel)) return true;
  if (rel === 'scripts/bootstrap-url.mjs') return true;
  if (rel.startsWith('src/')) return BACKEND_SRC_EXTS.has(path.posix.extname(rel).toLowerCase());
  if (rel.startsWith('node_modules/')) {
    return !rel.startsWith('node_modules/.bin/');
  }
  return false;
}

// Frontend compilado: só assets web. Nada de .txt/.pdf/.csv de um dist poluído.
const FRONTEND_DIST_EXTS = new Set([
  '.html', '.js', '.mjs', '.css', '.json', '.webmanifest',
  '.png', '.svg', '.ico', '.jpg', '.jpeg', '.webp', '.woff', '.woff2', '.map'
]);

export function isAllowedFrontendDistRel(relPath) {
  const rel = String(relPath).split(path.sep).join('/');
  return FRONTEND_DIST_EXTS.has(path.posix.extname(rel).toLowerCase());
}

// --- Cópia allowlisted ---

// Percorre `from` sem seguir symlinks. Copia só allowlist && !denylist.
// Devolve { copied, excludedForbidden, excludedOther } (caminhos relativos,
// só nomes — nunca conteúdo). Symlinks são sempre excluídos: um bundle tem
// de ser autónomo e um link pode apontar para fora (ex.: para a BD real).
export function copyAllowlisted({ from, to, allow, prefix = '' }) {
  const result = { copied: [], excludedForbidden: [], excludedOther: [] };
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const rel = path.relative(from, abs).split(path.sep).join('/');
      const shown = prefix ? `${prefix}/${rel}` : rel;
      if (entry.isSymbolicLink()) {
        // Symlink que a allowlist aceitaria é suspeito; fora dela (ex.:
        // node_modules/.bin) é só lixo de dev excluído.
        if (allow(rel) || forbiddenReason(rel)) {
          result.excludedForbidden.push({ path: shown, reason: 'symlink' });
        } else {
          result.excludedOther.push(shown);
        }
        continue;
      }
      if (entry.isDirectory()) {
        walk(abs);
        continue;
      }
      if (!entry.isFile()) {
        result.excludedOther.push(shown);
        continue;
      }
      const reason = forbiddenReason(rel);
      if (reason) {
        result.excludedForbidden.push({ path: shown, reason });
        continue;
      }
      if (!allow(rel)) {
        result.excludedOther.push(shown);
        continue;
      }
      const dest = path.join(to, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(abs, dest);
      result.copied.push(shown);
    }
  };
  walk(from);
  return result;
}

// --- Scan final do bundle ---

// Lista violações: qualquer ficheiro proibido em qualquer profundidade,
// symlinks, entradas de topo fora da allowlist e ficheiros obrigatórios em falta.
export function scanBundle(dir, { topLevel = null, required = [] } = {}) {
  const violations = [];
  if (topLevel) {
    for (const entry of fs.readdirSync(dir)) {
      if (!topLevel.has(entry)) {
        violations.push({ path: entry, reason: 'entrada de topo fora da allowlist' });
      }
    }
  }
  for (const rel of required) {
    if (!fs.existsSync(path.join(dir, rel))) {
      violations.push({ path: rel, reason: 'ficheiro obrigatório em falta' });
    }
  }
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const abs = path.join(current, entry.name);
      const rel = path.relative(dir, abs).split(path.sep).join('/');
      if (entry.isSymbolicLink()) {
        violations.push({ path: rel, reason: 'symlink' });
        continue;
      }
      if (entry.isDirectory()) {
        // Pasta de dados vazia também é violação: não pertence ao bundle.
        const reason = forbiddenSegmentReason(rel.split('/'));
        if (reason) {
          violations.push({ path: `${rel}/`, reason });
          continue;
        }
        walk(abs);
        continue;
      }
      const reason = forbiddenReason(rel);
      if (reason) violations.push({ path: rel, reason });
    }
  };
  walk(dir);
  return violations;
}

export function assertBundleClean(dir, options = {}) {
  const violations = scanBundle(dir, options);
  if (violations.length > 0) {
    const list = violations.map((v) => `  - ${v.path} (${v.reason})`).join('\n');
    throw new Error(`Bundle contaminado, packaging abortado:\n${list}`);
  }
  return violations;
}
