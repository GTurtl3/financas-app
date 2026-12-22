// Gate CI: nenhum dado pessoal/segredo rastreado pelo Git.
//
// Substitui o grep antigo do ci.yml (só sqlite/db/csv/xlsx/.env/data) pela
// mesma denylist do packaging (scripts/packaging-guard.mjs: .env*, BD/WAL/
// SHM, Cofre, backup.key, instance.secret, auth-*.json, Kit de Recuperação,
// extratos csv/tsv/xls/xlsx/ofx/qfx/qif/mt940/sta/pdf, chaves, arquivos) e
// acrescenta o que só faz sentido no repo: .npmrc/.netrc/credentials,
// node_modules rastreado, .ssh/.gnupg e formatos de backup/cofre extra.
// Única exceção: .env.example (template sem segredos, rastreado de
// propósito); qualquer outro .env.* falha. Código em src/**/imports/
// continua permitido (é código, não extratos), mas um extrato lá dentro
// continua a falhar pela extensão.
//
// Uso: node scripts/check-tracked-personal-data.mjs [caminhos...]
// Sem argumentos lê `git ls-files`; com argumentos verifica esses caminhos
// (testável sem repo).
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { forbiddenReason } from './packaging-guard.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// --- Regras extra (só repo) ---
const EXTRA_SEGMENTS = new Set(['node_modules', '.ssh', '.gnupg']);
const EXTRA_BASENAMES = new Set([
  '.npmrc', '.netrc', 'credentials.json', 'service-account.json', 'auth.json'
]);
const EXTRA_SUFFIXES = [
  '.sqlite3-wal', '.sqlite3-shm', '.sqlite3-journal',
  '.kdbx', '.ovpn', '.p8', '.gpg', '.dump', '.sql.gz', '.bak.gz'
];

// --- Public API ---
export function personalDataReason(relPath) {
  const rel = String(relPath).split(path.sep).join('/').replace(/^\.\//, '');
  const segments = rel.split('/').filter(Boolean);
  const base = (segments[segments.length - 1] || '').toLowerCase();
  // Template rastreado de propósito; .env/.env.production continuam proibidos.
  if (base === '.env.example') return null;
  for (const segment of segments.slice(0, -1)) {
    if (EXTRA_SEGMENTS.has(segment.toLowerCase())) return `pasta proibida "${segment}/"`;
  }
  if (EXTRA_BASENAMES.has(base)) return `ficheiro de credenciais "${base}"`;
  if (/^service-account.*\.json$/.test(base)) return `ficheiro de credenciais "${base}"`;
  for (const suffix of EXTRA_SUFFIXES) {
    if (base.endsWith(suffix)) return `extensão proibida "${suffix}"`;
  }
  return forbiddenReason(rel);
}

export function findPersonalDataViolations(paths) {
  const violations = [];
  for (const rel of paths) {
    const reason = personalDataReason(rel);
    if (reason) violations.push({ path: rel, reason });
  }
  return violations;
}

export function trackedFiles(cwd = repoRoot) {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd, encoding: 'utf-8' });
  return out.split('\0').filter(Boolean);
}

// --- CLI ---
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const paths = process.argv.length > 2 ? process.argv.slice(2) : trackedFiles();
  const violations = findPersonalDataViolations(paths);
  if (violations.length > 0) {
    console.error('Ficheiros de dados pessoais/segredos rastreados pelo Git:');
    for (const violation of violations) {
      console.error(`  - ${violation.path} (${violation.reason})`);
    }
    process.exit(1);
  }
  console.log(`Sem dados pessoais rastreados (${paths.length} ficheiros verificados).`);
}
