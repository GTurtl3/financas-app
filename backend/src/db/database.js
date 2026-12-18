// Imports
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { ensurePrivateDirectory, hardenSensitivePaths } from '../utils/permissions.js';

// Variables
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
let dbInstance = null;

// Helper Methods
const BACKEND_DIR = path.resolve(__dirname, '..', '..');

export function resolveDatabasePath(configuredPath = process.env.DB_PATH || '../data/financas.sqlite') {
  // Relativo à pasta backend/, nunca ao cwd: arrancar o servidor de outra
  // pasta não pode criar uma base de dados nova noutro sítio.
  return path.resolve(BACKEND_DIR, configuredPath);
}

function restrictPermissions(filePath, mode) {
  try {
    fs.chmodSync(filePath, mode);
  } catch {
    // Windows e alguns filesystems ignoram modos POSIX; não bloquear o arranque.
  }
}

function ensureDirectoryExists(filePath) {
  ensurePrivateDirectory(path.dirname(filePath));
}

function runSqlFile(db, fileName) {
  const sqlPath = path.join(__dirname, fileName);
  const sqlContent = fs.readFileSync(sqlPath, 'utf-8');
  db.exec(sqlContent);
}

function ensurePeopleTypeColumn(db) {
  const columns = db.prepare('PRAGMA table_info(people)').all();
  const hasType = columns.some((col) => col.name === 'type');
  if (!hasType) {
    db.exec(
      "ALTER TABLE people ADD COLUMN type TEXT NOT NULL DEFAULT 'PERSON' CHECK (type IN ('PERSON', 'ENTITY'))"
    );
  }
}

function ensureTransactionPersonIdColumn(db) {
  const columns = db.prepare('PRAGMA table_info(transactions)').all();
  const hasPersonId = columns.some((col) => col.name === 'person_id');
  if (!hasPersonId) {
    db.exec('ALTER TABLE transactions ADD COLUMN person_id INTEGER REFERENCES people(id) ON DELETE SET NULL');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_transactions_person ON transactions(person_id)');
}

function ensureCategoriesSupportBothType(db) {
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

function ensureRulePersonIdColumn(db) {
  const columns = db.prepare('PRAGMA table_info(categorization_rules)').all();
  const hasPersonId = columns.some((col) => col.name === 'person_id');
  if (!hasPersonId) {
    db.exec('ALTER TABLE categorization_rules ADD COLUMN person_id INTEGER REFERENCES people(id) ON DELETE SET NULL');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_rules_person ON categorization_rules(person_id)');
}


function ensureGenericAccounts(db) {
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
      db.exec(`INSERT INTO accounts_generic (id, name, type, parser_type, initial_balance, currency, is_active, created_at)
        SELECT id, name, ${typeExpr}, ${parserExpr},
          ${col('initial_balance', '0')}, ${col('currency', "'EUR'")},
          ${col('is_active', '1')}, ${col('created_at', "datetime('now')")} FROM accounts`);
      db.exec('DROP TABLE accounts');
      db.exec('ALTER TABLE accounts_generic RENAME TO accounts');
    })();
  } finally { db.pragma('foreign_keys = ON'); }
  const fkErrors = db.pragma('foreign_key_check');
  if (fkErrors.length > 0) throw new Error('Falha de integridade após migração de accounts.');
}

function ensureDefaultTagsSeeded(db) {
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

function isDatabaseSeeded(db) {
  const row = db.prepare('SELECT COUNT(*) AS total FROM accounts').get();
  return row.total > 0;
}

// Main Logic
export function initDatabase() {
  if (dbInstance) {
    return dbInstance;
  }

  const dbPath = resolveDatabasePath();
  ensureDirectoryExists(dbPath);
  restrictPermissions(path.dirname(dbPath), 0o700);

  const db = new Database(dbPath);
  restrictPermissions(dbPath, 0o600);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  // WAL/SHM nascem com o journal: restringir depois de existirem.
  hardenSensitivePaths(dbPath);

  runSqlFile(db, 'schema.sql');
  ensurePeopleTypeColumn(db);
  ensureTransactionPersonIdColumn(db);
  ensureCategoriesSupportBothType(db);
  ensureRulePersonIdColumn(db);
  ensureGenericAccounts(db);

  if (!isDatabaseSeeded(db)) {
    runSqlFile(db, 'seed.sql');
  }

  ensureDefaultTagsSeeded(db);

  dbInstance = db;
  return dbInstance;
}

export function getDatabase() {
  if (!dbInstance) {
    return initDatabase();
  }
  return dbInstance;
}
export function closeDatabase() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
