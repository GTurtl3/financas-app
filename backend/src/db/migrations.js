// Migrações versionadas (PRAGMA user_version). Aditivas e transacionais:
// falha a meio faz rollback total; quem chama faz backup verificado antes.
// Categorias continuam planas; reembolsos/dívidas não mudam nesta fase;
// undo estende audit_log (after_json), sem tabelas paralelas.
import { extractPaymentMethod, normalizedKey } from '../utils/merchant.js';
import { isUncategorizedTransferLike } from '../utils/transferLike.js';

export const SCHEMA_VERSION = 2;

function columns(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
}

function addColumn(db, table, name, definition) {
  if (!columns(db, table).includes(name)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  }
}

// Migração 1: classificação auditável em transactions + after_json no audit.
function migration1(db) {
  addColumn(db, 'transactions', 'payment_method', 'TEXT');
  addColumn(db, 'transactions', 'normalized_key', 'TEXT');
  addColumn(db, 'transactions', 'classification_source', "TEXT NOT NULL DEFAULT 'unclassified'");
  addColumn(db, 'transactions', 'confidence', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(db, 'transactions', 'is_locked', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(db, 'transactions', 'review_status', "TEXT NOT NULL DEFAULT 'needs_review'");
  if (columns(db, 'audit_log').length) addColumn(db, 'audit_log', 'after_json', 'TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS idx_transactions_normalized_key ON transactions(normalized_key)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_transactions_review_status ON transactions(review_status)');

  // Backfill só do derivável. Origem manual antiga é desconhecida:
  // is_locked fica 0 (honesto) e categorizados ficam migration_review.
  const rows = db.prepare(
    'SELECT id, description, category_id, type FROM transactions WHERE normalized_key IS NULL'
  ).all();
  const update = db.prepare(`UPDATE transactions SET payment_method = ?, normalized_key = ?,
    classification_source = ?, review_status = ? WHERE id = ?`);
  for (const tx of rows) {
    const source = tx.category_id ? 'migration_review' : 'unclassified';
    const review = isUncategorizedTransferLike(tx)
      ? 'unpaired_transfer'
      : (tx.category_id ? 'ok' : 'needs_review');
    update.run(extractPaymentMethod(tx.description), normalizedKey(tx.description), source, review, tx.id);
  }
}

// Migração 2: updated_at em transactions + checkpoints de saldo por conta.
// As colunas accounts.statement_* ficam como espelho do checkpoint mais
// recente (compatibilidade dos cálculos de saldo existentes); o histórico
// completo vive em account_balance_checkpoints.
function migration2(db) {
  // ALTER ADD COLUMN não aceita DEFAULT não constante: coluna anulável,
  // backfill de created_at; a app grava sempre updated_at (ms) ao editar.
  addColumn(db, 'transactions', 'updated_at', 'TEXT');
  db.exec("UPDATE transactions SET updated_at = created_at WHERE updated_at IS NULL");
  db.exec(`CREATE TABLE IF NOT EXISTS account_balance_checkpoints (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    balance_cents INTEGER NOT NULL,
    checkpoint_date TEXT,
    max_tx_id INTEGER,
    source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('migration', 'statement', 'manual')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_checkpoints_unique
    ON account_balance_checkpoints(account_id, balance_cents,
      COALESCE(checkpoint_date, ''), COALESCE(max_tx_id, -1))`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_checkpoints_account_date
    ON account_balance_checkpoints(account_id, checkpoint_date, id)`);
  const accountCols = columns(db, 'accounts');
  if (accountCols.includes('statement_balance')) {
    const dateCol = accountCols.includes('statement_balance_date')
      ? 'statement_balance_date' : 'NULL';
    const maxCol = accountCols.includes('statement_balance_max_tx_id')
      ? 'statement_balance_max_tx_id' : 'NULL';
    db.exec(`INSERT OR IGNORE INTO account_balance_checkpoints
        (account_id, balance_cents, checkpoint_date, max_tx_id, source)
      SELECT id, statement_balance, ${dateCol}, ${maxCol}, 'migration'
      FROM accounts WHERE statement_balance IS NOT NULL`);
  }
}

export const MIGRATIONS = [
  { version: 1, up: migration1 },
  { version: 2, up: migration2 }
];

// Corre migrações pendentes numa transação única. Devolve versões aplicadas.
export function runMigrations(db, migrations = MIGRATIONS) {
  const current = db.pragma('user_version', { simple: true });
  const pending = migrations.filter((m) => m.version > current)
    .sort((a, b) => a.version - b.version);
  if (!pending.length) return [];
  db.transaction(() => {
    for (const migration of pending) {
      migration.up(db);
      db.pragma(`user_version = ${migration.version}`);
    }
  })();
  return pending.map((m) => m.version);
}

export function pendingMigrations(db) {
  const current = db.pragma('user_version', { simple: true });
  return MIGRATIONS.filter((m) => m.version > current).map((m) => m.version);
}
