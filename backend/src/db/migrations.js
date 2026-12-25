// Migrações versionadas (PRAGMA user_version). Aditivas e transacionais:
// falha a meio faz rollback total; quem chama faz backup verificado antes.
// Categorias continuam planas; reembolsos/dívidas não mudam nesta fase;
// undo estende audit_log (after_json), sem tabelas paralelas.
import { extractPaymentMethod, isGenericAliasPattern, normalizedKey, normalizeText } from '../utils/merchant.js';
import { isUncategorizedTransferLike } from '../utils/transferLike.js';

export const SCHEMA_VERSION = 3;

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


// Migração 3: motor de correspondências (PR1). Só o novo: normalized_key,
// payment_method e confidence já existem (v1). confidence persistido é
// sempre inteiro 0-100; legado float 0..1 é normalizado na fronteira.
// Uma só fonte de efeito por movimento: transaction_links regista a
// correspondência, quem deduz nos totais é uma única camada (PR2), com
// invariante SUM(allocated_cents) <= ABS(amount) da origem.
function tableExists(db, table) {
  return Boolean(db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
}

function txInvariants(db) {
  if (!tableExists(db, 'transactions')) return '[]';
  return JSON.stringify(db.prepare(
    'SELECT account_id, COUNT(*) n, COALESCE(SUM(amount), 0) s FROM transactions GROUP BY account_id ORDER BY account_id'
  ).all());
}

function migration3(db) {
  const before = txInvariants(db);
  if (!tableExists(db, 'audit_log')) {
    db.exec(`CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL, entity TEXT, entity_id INTEGER, details TEXT,
      after_json TEXT, undone_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  }
  // automation_runs primeiro: transactions.auto_run_id referencia-a.
  db.exec(`CREATE TABLE IF NOT EXISTS automation_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trigger_source TEXT NOT NULL CHECK (trigger_source IN ('IMPORT', 'MANUAL_RUN', 'GROUP_DECISION')),
    mode TEXT NOT NULL DEFAULT 'BALANCED' CHECK (mode IN ('CONSERVATIVE', 'BALANCED', 'AGGRESSIVE')),
    status TEXT NOT NULL DEFAULT 'APPLIED' CHECK (status IN ('APPLIED', 'UNDONE')),
    summary_json TEXT NOT NULL DEFAULT '{}',
    total_affected INTEGER NOT NULL DEFAULT 0,
    exceptions_count INTEGER NOT NULL DEFAULT 0,
    audit_log_id INTEGER REFERENCES audit_log(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    undone_at TEXT
  )`);
  addColumn(db, 'transactions', 'detected_kind',
    "TEXT CHECK (detected_kind IS NULL OR detected_kind IN ('OWN_INTERNAL_TRANSFER','REIMBURSEMENT','THIRD_PARTY_PASSTHROUGH','SALARY_INCOME','MERCHANT_EXPENSE','DUPLICATE','RECURRING','BANK_FEE_INTEREST','ATM_WITHDRAWAL'))");
  addColumn(db, 'transactions', 'classification_reason', 'TEXT');
  addColumn(db, 'transactions', 'auto_run_id',
    'INTEGER REFERENCES automation_runs(id) ON DELETE SET NULL');
  if (tableExists(db, 'people')) {
    addColumn(db, 'people', 'default_category_id',
      'INTEGER REFERENCES categories(id) ON DELETE SET NULL');
    addColumn(db, 'people', 'entity_role',
      "TEXT NOT NULL DEFAULT 'STANDARD' CHECK (entity_role IN ('STANDARD','EMPLOYER','WALLET_TOPUP','BANK_INSTITUTION','FAMILY_SHARED'))");
  }
  if (tableExists(db, 'categorization_rules')) {
    addColumn(db, 'categorization_rules', 'origin',
      "TEXT NOT NULL DEFAULT 'MANUAL' CHECK (origin IN ('MANUAL','LEARNED'))");
    addColumn(db, 'categorization_rules', 'auto_apply_enabled', 'INTEGER NOT NULL DEFAULT 1');
    addColumn(db, 'categorization_rules', 'allow_large_amount', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'categorization_rules', 'applied_count', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'categorization_rules', 'corrected_count', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'categorization_rules', 'paused_reason', 'TEXT');
  }
  // Alias ambíguo é rejeitado: padrão normalizado único global.
  db.exec(`CREATE TABLE IF NOT EXISTS entity_aliases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    normalized_pattern TEXT NOT NULL UNIQUE,
    match_type TEXT NOT NULL DEFAULT 'EXACT' CHECK (match_type IN ('EXACT','STARTS_WITH','IBAN')),
    hits_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS transaction_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    link_type TEXT NOT NULL CHECK (link_type IN ('INTERNAL_TRANSFER','REIMBURSEMENT','PASSTHROUGH','SPLIT_TRANSFER','FEE_OF')),
    source_tx_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    target_tx_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    allocated_cents INTEGER NOT NULL CHECK (allocated_cents > 0),
    confidence INTEGER NOT NULL DEFAULT 0 CHECK (confidence BETWEEN 0 AND 100),
    status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN ('AUTO','CONFIRMED','REJECTED')),
    reason_json TEXT,
    auto_run_id INTEGER REFERENCES automation_runs(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(link_type, source_tx_id, target_tx_id),
    CHECK (source_tx_id <> target_tx_id)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS classification_feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    normalized_key TEXT NOT NULL,
    detected_kind TEXT,
    previous_category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    new_category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    previous_source TEXT,
    previous_confidence INTEGER CHECK (previous_confidence IS NULL OR previous_confidence BETWEEN 0 AND 100),
    rule_id INTEGER REFERENCES categorization_rules(id) ON DELETE SET NULL,
    person_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
    feedback_type TEXT NOT NULL CHECK (feedback_type IN ('CONFIRMED','CORRECTED','REJECTED')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_tx_detected_kind ON transactions(detected_kind)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_tx_auto_run ON transactions(auto_run_id) WHERE auto_run_id IS NOT NULL');
  db.exec('CREATE INDEX IF NOT EXISTS idx_tx_links_source ON transaction_links(source_tx_id, status)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_tx_links_target ON transaction_links(target_tx_id, status)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_tx_links_type_status ON transaction_links(link_type, status)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_feedback_rule_created ON classification_feedback(rule_id, created_at)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_feedback_key ON classification_feedback(normalized_key)');
  // confidence 0-100: normalizar legado (float 0..1 -> percentagem) e
  // proteger escritas futuras (ALTER não adiciona CHECK a coluna antiga).
  db.exec(`UPDATE transactions SET confidence = CASE
      WHEN confidence IS NULL OR confidence < 0 THEN 0
      WHEN confidence > 0 AND confidence <= 1 THEN CAST(ROUND(confidence * 100) AS INTEGER)
      WHEN confidence > 100 THEN 100
      ELSE CAST(ROUND(confidence) AS INTEGER) END`);
  db.exec(`CREATE TRIGGER IF NOT EXISTS trg_tx_confidence_range_insert
    AFTER INSERT ON transactions WHEN NEW.confidence < 0 OR NEW.confidence > 100
      OR (NEW.confidence > 0 AND NEW.confidence <= 1 AND typeof(NEW.confidence) = 'real')
    BEGIN UPDATE transactions SET confidence = CASE
      WHEN NEW.confidence < 0 THEN 0
      WHEN NEW.confidence > 100 THEN 100
      ELSE CAST(ROUND(NEW.confidence * 100) AS INTEGER) END WHERE id = NEW.id; END`);
  db.exec(`CREATE TRIGGER IF NOT EXISTS trg_tx_confidence_range_update
    AFTER UPDATE OF confidence ON transactions WHEN NEW.confidence < 0 OR NEW.confidence > 100
      OR (NEW.confidence > 0 AND NEW.confidence <= 1 AND typeof(NEW.confidence) = 'real')
    BEGIN UPDATE transactions SET confidence = CASE
      WHEN NEW.confidence < 0 THEN 0
      WHEN NEW.confidence > 100 THEN 100
      ELSE CAST(ROUND(NEW.confidence * 100) AS INTEGER) END WHERE id = NEW.id; END`);
  // Invariante de dedução: total alocado por origem nunca excede |amount|.
  db.exec(`CREATE TRIGGER IF NOT EXISTS trg_tx_links_allocated_cap_insert
    BEFORE INSERT ON transaction_links WHEN NEW.status <> 'REJECTED' AND (
      SELECT COALESCE(SUM(allocated_cents), 0) FROM transaction_links
      WHERE source_tx_id = NEW.source_tx_id AND status <> 'REJECTED')
      + NEW.allocated_cents > (SELECT ABS(amount) FROM transactions WHERE id = NEW.source_tx_id)
    BEGIN SELECT RAISE(ABORT, 'allocated_cents excede ABS(amount) da origem'); END`);
  db.exec(`CREATE TRIGGER IF NOT EXISTS trg_tx_links_allocated_cap_update
    BEFORE UPDATE ON transaction_links WHEN NEW.status <> 'REJECTED' AND (
      SELECT COALESCE(SUM(allocated_cents), 0) FROM transaction_links
      WHERE source_tx_id = NEW.source_tx_id AND status <> 'REJECTED' AND id <> NEW.id)
      + NEW.allocated_cents > (SELECT ABS(amount) FROM transactions WHERE id = NEW.source_tx_id)
    BEGIN SELECT RAISE(ABORT, 'allocated_cents excede ABS(amount) da origem'); END`);

  const report = backfillLinksAndAliases(db);
  if (txInvariants(db) !== before) throw new Error('Migração v3 alterou COUNT/SUM por conta');
  const integrity = db.pragma('integrity_check');
  if (!integrity.length || integrity[0].integrity_check !== 'ok') {
    throw new Error('Migração v3 falhou integrity_check');
  }
  db.prepare('INSERT INTO audit_log (action, entity, details) VALUES (?, ?, ?)')
    .run('migration_v3_backfill', 'transaction_links', JSON.stringify(report));
}

// Backfill linked_transaction_id -> transaction_links (dedupe dos dois
// sentidos, órfãos reportados, nada apagado) e match_keywords -> aliases
// (genéricos/ambíguos rejeitados e reportados).
function backfillLinksAndAliases(db) {
  const report = { links_created: 0, orphan_linked_ids: [], asymmetric_linked_ids: [],
    aliases_created: 0, ambiguous_aliases: [], generic_aliases_rejected: 0 };
  const txs = new Map(db.prepare(
    'SELECT id, amount, linked_transaction_id FROM transactions').all().map((t) => [t.id, t]));
  const seen = new Set();
  const insertLink = db.prepare(`INSERT OR IGNORE INTO transaction_links
    (link_type, source_tx_id, target_tx_id, allocated_cents, confidence, status, reason_json)
    VALUES ('INTERNAL_TRANSFER', ?, ?, ?, 100, 'CONFIRMED', ?)`);
  for (const tx of txs.values()) {
    const otherId = tx.linked_transaction_id;
    if (!otherId) continue;
    if (otherId === tx.id || !txs.has(otherId)) { report.orphan_linked_ids.push(tx.id); continue; }
    const key = [Math.min(tx.id, otherId), Math.max(tx.id, otherId)].join(':');
    if (seen.has(key)) continue;
    seen.add(key);
    const other = txs.get(otherId);
    if (other.linked_transaction_id !== tx.id) report.asymmetric_linked_ids.push(tx.id);
    const source = tx.amount <= other.amount ? tx : other;
    const target = source === tx ? other : tx;
    const allocated = Math.min(Math.abs(source.amount), Math.abs(target.amount));
    if (allocated <= 0) { report.orphan_linked_ids.push(tx.id); continue; }
    const info = insertLink.run(source.id, target.id, allocated,
      JSON.stringify({ reasons: ['linked_transaction_id_backfill'] }));
    report.links_created += info.changes;
  }
  if (tableExists(db, 'people') && columns(db, 'people').includes('match_keywords')) {
    const byPattern = new Map();
    for (const person of db.prepare(
      "SELECT id, match_keywords FROM people WHERE match_keywords IS NOT NULL AND TRIM(match_keywords) <> ''").all()) {
      for (const raw of String(person.match_keywords).split(',')) {
        const pattern = normalizeText(raw);
        if (!pattern) continue;
        if (isGenericAliasPattern(pattern)) { report.generic_aliases_rejected += 1; continue; }
        if (!byPattern.has(pattern)) byPattern.set(pattern, new Set());
        byPattern.get(pattern).add(person.id);
      }
    }
    const insertAlias = db.prepare(
      'INSERT OR IGNORE INTO entity_aliases (person_id, normalized_pattern) VALUES (?, ?)');
    for (const [pattern, owners] of byPattern) {
      if (owners.size > 1) { report.ambiguous_aliases.push(pattern); continue; }
      report.aliases_created += insertAlias.run([...owners][0], pattern).changes;
    }
  }
  return report;
}

export const MIGRATIONS = [
  { version: 1, up: migration1 },
  { version: 2, up: migration2 },
  { version: 3, up: migration3 }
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
