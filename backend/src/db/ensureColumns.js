// Helpers legados de colunas/seed (ensure*) da inicialização da BD
// (ADR 006). Extraídos de database.js sem mudança de comportamento:
// mesmo SQL, mesmas condições; database.js mantém a ordem de chamadas.

export function ensurePeopleTypeColumn(db) {
  const columns = db.prepare('PRAGMA table_info(people)').all();
  const hasType = columns.some((col) => col.name === 'type');
  if (!hasType) {
    db.exec(
      "ALTER TABLE people ADD COLUMN type TEXT NOT NULL DEFAULT 'PERSON' CHECK (type IN ('PERSON', 'ENTITY'))"
    );
  }
}

export function ensureTransactionPersonIdColumn(db) {
  const columns = db.prepare('PRAGMA table_info(transactions)').all();
  const hasPersonId = columns.some((col) => col.name === 'person_id');
  if (!hasPersonId) {
    db.exec('ALTER TABLE transactions ADD COLUMN person_id INTEGER REFERENCES people(id) ON DELETE SET NULL');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_transactions_person ON transactions(person_id)');
}

export function ensureCategoriesSupportBothType(db) {
  const tableDef = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'categories'")
    .get();

  if (!tableDef || tableDef.sql.includes("'BOTH'")) {
    return;
  }

  // No SQLite, PRAGMA foreign_keys tem de ser alterado FORA da transação
  db.pragma('foreign_keys = OFF');
  try {
    const migrateCategories = db.transaction(() => {
      db.exec(`
        CREATE TABLE categories_v3 (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          type TEXT NOT NULL CHECK (type IN ('EXPENSE', 'INCOME', 'BOTH')),
          color TEXT NOT NULL DEFAULT '#64748B',
          icon TEXT NOT NULL DEFAULT 'tag',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
      `);

      db.exec(`
        INSERT INTO categories_v3 (id, name, type, color, icon, created_at)
        SELECT id, name, type, color, icon, created_at FROM categories
      `);

      db.exec('DROP TABLE categories');
      db.exec('ALTER TABLE categories_v3 RENAME TO categories');
    });

    migrateCategories();
  } finally {
    db.pragma('foreign_keys = ON');
  }

  const fkErrors = db.pragma('foreign_key_check');
  if (fkErrors.length > 0) {
    throw new Error('Falha de integridade referencial após migração de categories.');
  }
}

export function ensureRulePersonIdColumn(db) {
  const columns = db.prepare('PRAGMA table_info(categorization_rules)').all();
  const hasPersonId = columns.some((col) => col.name === 'person_id');
  if (!hasPersonId) {
    db.exec('ALTER TABLE categorization_rules ADD COLUMN person_id INTEGER REFERENCES people(id) ON DELETE SET NULL');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_rules_person ON categorization_rules(person_id)');
}


export function ensureGenericAccounts(db) {
  const def = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='accounts'").get();
  if (!def || def.sql.includes("'GENERIC'")) return;
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      db.exec(`CREATE TABLE accounts_generic (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL CHECK (type IN ('BANK', 'REVOLUT', 'CASH', 'CARD', 'OTHER')),
        parser_type TEXT NOT NULL DEFAULT 'MANUAL' CHECK (parser_type IN ('SANTANDER', 'REVOLUT', 'MANUAL', 'GENERIC')),
        initial_balance INTEGER NOT NULL DEFAULT 0,
        statement_balance INTEGER,
        statement_balance_date TEXT,
        statement_balance_max_tx_id INTEGER,
        currency TEXT NOT NULL DEFAULT 'EUR',
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`);
      const cols = db.prepare('PRAGMA table_info(accounts)').all().map((c) => c.name);
      const col = (name, fallback) => (cols.includes(name) ? name : fallback);
      const typeExpr = cols.includes('type')
        ? "CASE WHEN type IN ('BANK','REVOLUT','CASH','CARD','OTHER') THEN type ELSE 'BANK' END" : "'BANK'";
      const parserExpr = cols.includes('parser_type')
        ? "CASE WHEN parser_type IN ('SANTANDER','REVOLUT','MANUAL','GENERIC') THEN parser_type ELSE 'MANUAL' END" : "'MANUAL'";
      db.exec(`INSERT INTO accounts_generic (id, name, type, parser_type, initial_balance,
          statement_balance, statement_balance_date, statement_balance_max_tx_id,
          currency, is_active, created_at)
        SELECT id, name, ${typeExpr}, ${parserExpr},
          ${col('initial_balance', '0')},
          ${col('statement_balance', 'NULL')}, ${col('statement_balance_date', 'NULL')},
          ${col('statement_balance_max_tx_id', 'NULL')},
          ${col('currency', "'EUR'")},
          ${col('is_active', '1')}, ${col('created_at', "datetime('now')")} FROM accounts`);
      db.exec('DROP TABLE accounts');
      db.exec('ALTER TABLE accounts_generic RENAME TO accounts');
    })();
  } finally { db.pragma('foreign_keys = ON'); }
  const fkErrors = db.pragma('foreign_key_check');
  if (fkErrors.length > 0) throw new Error('Falha de integridade após migração de accounts.');
}

export function ensureSnapshotOwedColumn(db) {
  const cols = db.prepare('PRAGMA table_info(net_worth_snapshots)').all().map((c) => c.name);
  if (cols.length && !cols.includes('owed_to_me_cents')) {
    db.exec('ALTER TABLE net_worth_snapshots ADD COLUMN owed_to_me_cents INTEGER NOT NULL DEFAULT 0');
  }
}

export function ensureSettlementOriginalTypeColumn(db) {
  const cols = db.prepare('PRAGMA table_info(debt_settlements)').all().map((c) => c.name);
  if (cols.length && !cols.includes('original_transaction_type')) {
    db.exec('ALTER TABLE debt_settlements ADD COLUMN original_transaction_type TEXT');
  }
}

export function ensureStatementBalanceColumns(db) {
  const cols = db.prepare('PRAGMA table_info(accounts)').all().map((c) => c.name);
  if (!cols.includes('statement_balance')) db.exec('ALTER TABLE accounts ADD COLUMN statement_balance INTEGER');
  if (!cols.includes('statement_balance_date')) db.exec('ALTER TABLE accounts ADD COLUMN statement_balance_date TEXT');
  // Maior id de movimento existente quando o saldo de extrato foi registado:
  // distingue movimentos incluídos no extrato de retroativos criados depois.
  if (!cols.includes('statement_balance_max_tx_id')) db.exec('ALTER TABLE accounts ADD COLUMN statement_balance_max_tx_id INTEGER');
}

export function ensureDefaultTagsSeeded(db) {
  const row = db.prepare('SELECT COUNT(*) AS total FROM tags').get();
  if (row.total > 0) return;

  db.exec(`
    INSERT OR IGNORE INTO tags (name, color) VALUES
      ('MBWAY', '#EF4444'),
      ('Fixo', '#3B82F6'),
      ('Férias', '#14B8A6'),
      ('Reembolsável', '#F59E0B')
  `);
}

// Categorias reais em falta (pedidas pelo utilizador): entram uma vez
// em BDs existentes sem renomear/apagar nada; marcador próprio para
// não ressuscitarem se forem apagadas depois.
export function ensureRealCategories(db) {
  if (!tableExists(db, 'categories') || !tableExists(db, 'app_settings')) return;
  if (db.prepare("SELECT value FROM app_settings WHERE key = 'real_categories_v1'").get()) return;
  db.exec(`
    INSERT OR IGNORE INTO categories (name, type, color, icon) VALUES
      ('Transferências entre Pessoas', 'BOTH', '#0EA5E9', 'users'),
      ('Reembolsos e Partilhas', 'BOTH', '#F97316', 'hand-coins'),
      ('Poupança e Investimento', 'BOTH', '#059669', 'piggy-bank'),
      ('Crédito e Dívidas', 'BOTH', '#DC2626', 'landmark')
  `);
  db.prepare("INSERT OR IGNORE INTO app_settings (key, value) VALUES ('real_categories_v1', '1')").run();
}

// v2: categorias reais em falta pedidas depois (Saúde já existia no seed;
// INSERT OR IGNORE por nome exato, marcador próprio anti-ressurreição).
export function ensureRealCategoriesV2(db) {
  if (!tableExists(db, 'categories') || !tableExists(db, 'app_settings')) return;
  if (db.prepare("SELECT value FROM app_settings WHERE key = 'real_categories_v2'").get()) return;
  db.exec(`
    INSERT OR IGNORE INTO categories (name, type, color, icon) VALUES
      ('Educação e Formação', 'EXPENSE', '#6366F1', 'graduation-cap'),
      ('Saúde', 'EXPENSE', '#EF4444', 'heart-pulse'),
      ('Alimentação e Supermercado', 'EXPENSE', '#10B981', 'shopping-cart'),
      ('Trabalho e Negócio', 'BOTH', '#0F766E', 'briefcase-business'),
      ('Viagens', 'EXPENSE', '#0284C7', 'plane'),
      ('Animais', 'EXPENSE', '#A16207', 'paw-print')
  `);
  db.prepare("INSERT OR IGNORE INTO app_settings (key, value) VALUES ('real_categories_v2', '1')").run();
}

export function tableExists(db, name) {
  return Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
}

export function seedAlreadyDone(db) {
  if (!tableExists(db, 'app_settings')) return false;
  return Boolean(db.prepare("SELECT value FROM app_settings WHERE key = 'seed_completed'").get());
}
