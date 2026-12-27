// Imports
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { ensurePrivateDirectory, hardenSensitivePaths } from '../utils/permissions.js';
import { pendingMigrations, runMigrations } from './migrations.js';
import { env } from '../config/env.js';

// Variables
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
let dbInstance = null;
let memoryMode = false;
let writeHook = null;
let suppressWriteHook = false;
let writeGateClosed = false;

// Helper Methods
const BACKEND_DIR = path.resolve(__dirname, '..', '..');

export function resolveDatabasePath(configuredPath = env.dbPath()) {
  // Relativo à pasta backend/, nunca ao cwd: arrancar o servidor de outra
  // pasta não pode criar uma base de dados nova noutro sítio.
  return path.resolve(BACKEND_DIR, configuredPath);
}

export function vaultPathFor(databasePath = resolveDatabasePath()) {
  return `${databasePath}.vault`;
}

export function isVaultPresent(databasePath = resolveDatabasePath()) {
  return fs.existsSync(vaultPathFor(databasePath))
    || fs.existsSync(`${vaultPathFor(databasePath)}.prev`);
}

export function vaultLockedError() {
  const error = new Error('Cofre bloqueado. Desbloqueia o Cofre para continuar.');
  error.status = 423;
  error.code = 'VAULT_LOCKED';
  return error;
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

function ensureSnapshotOwedColumn(db) {
  const cols = db.prepare('PRAGMA table_info(net_worth_snapshots)').all().map((c) => c.name);
  if (cols.length && !cols.includes('owed_to_me_cents')) {
    db.exec('ALTER TABLE net_worth_snapshots ADD COLUMN owed_to_me_cents INTEGER NOT NULL DEFAULT 0');
  }
}

function ensureSettlementOriginalTypeColumn(db) {
  const cols = db.prepare('PRAGMA table_info(debt_settlements)').all().map((c) => c.name);
  if (cols.length && !cols.includes('original_transaction_type')) {
    db.exec('ALTER TABLE debt_settlements ADD COLUMN original_transaction_type TEXT');
  }
}

function ensureStatementBalanceColumns(db) {
  const cols = db.prepare('PRAGMA table_info(accounts)').all().map((c) => c.name);
  if (!cols.includes('statement_balance')) db.exec('ALTER TABLE accounts ADD COLUMN statement_balance INTEGER');
  if (!cols.includes('statement_balance_date')) db.exec('ALTER TABLE accounts ADD COLUMN statement_balance_date TEXT');
  // Maior id de movimento existente quando o saldo de extrato foi registado:
  // distingue movimentos incluídos no extrato de retroativos criados depois.
  if (!cols.includes('statement_balance_max_tx_id')) db.exec('ALTER TABLE accounts ADD COLUMN statement_balance_max_tx_id INTEGER');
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

function tableExists(db, name) {
  return Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
}

function seedAlreadyDone(db) {
  if (!tableExists(db, 'app_settings')) return false;
  return Boolean(db.prepare("SELECT value FROM app_settings WHERE key = 'seed_completed'").get());
}

// Gate de escrita (restauro): enquanto fechado, escritas concorrentes
// recebem 503 em vez de serem aceites e depois perdidas na troca da BD.
// Escritas internas de schema/migração (suppressWriteHook) passam.
export function setDatabaseWriteGate(closed) { writeGateClosed = Boolean(closed); }
export function isDatabaseWriteGateClosed() { return writeGateClosed; }
function assertWriteGateOpen() {
  if (writeGateClosed && !suppressWriteHook) {
    const error = new Error('Restauro em curso. Aguarda um momento e tenta outra vez.');
    error.status = 503;
    error.code = 'RESTORE_IN_PROGRESS';
    throw error;
  }
}

function notifyDatabaseWrite() {
  if (!suppressWriteHook && writeHook) writeHook();
}

// No modo Cofre a BD vive em memória: cada escrita marca o estado como
// sujo e o vaultService persiste (debounce + flush antes da resposta).
function wrapDatabaseWrites(db) {
  const originalPrepare = db.prepare.bind(db);
  db.prepare = (...args) => {
    const statement = originalPrepare(...args);
    if (!statement.__vaultWrapped) {
      const originalRun = statement.run.bind(statement);
      statement.run = (...runArgs) => {
        assertWriteGateOpen();
        const result = originalRun(...runArgs);
        notifyDatabaseWrite();
        return result;
      };
      statement.__vaultWrapped = true;
    }
    return statement;
  };
  const originalExec = db.exec.bind(db);
  db.exec = (...args) => {
    assertWriteGateOpen();
    const result = originalExec(...args);
    notifyDatabaseWrite();
    return result;
  };
  const originalTransaction = db.transaction.bind(db);
  db.transaction = (fn) => {
    const transaction = originalTransaction(fn);
    return (...args) => {
      assertWriteGateOpen();
      const result = transaction(...args);
      notifyDatabaseWrite();
      return result;
    };
  };
  return db;
}

// Pesquisa sem acentos/maiúsculas: "alimentacao" encontra "Alimentação".
function registerSearchFunction(db) {
  db.function('unaccent_lower', { deterministic: true }, (value) =>
    String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());
}

function applySchemaAndSeed(db, preMigrationBackup = null) {
  registerSearchFunction(db);
  suppressWriteHook = true;
  try {
    // Antes do schema: BD nova (sem tabelas) vs BD existente. Contar contas
    // ressuscitava o seed depois de o utilizador apagar tudo; o marcador
    // persistente + esta deteção garantem seed uma única vez, só no arranque
    // inicial. BDs antigas sem tabela de tags recebem as tags base uma vez.
    const isFreshDatabase = !tableExists(db, 'accounts');
    const hadTagsTable = tableExists(db, 'tags');
    const alreadySeeded = seedAlreadyDone(db);
    runSqlFile(db, 'schema.sql');
    ensurePeopleTypeColumn(db);
    ensureTransactionPersonIdColumn(db);
    ensureCategoriesSupportBothType(db);
    ensureRulePersonIdColumn(db);
    ensureGenericAccounts(db);
    ensureStatementBalanceColumns(db);
    ensureSettlementOriginalTypeColumn(db);
    ensureSnapshotOwedColumn(db);
    // Migrações versionadas: backup verificado antes (BD existente, modo
    // ficheiro); a migração em si é transacional (rollback total em falha).
    if (!isFreshDatabase && preMigrationBackup && pendingMigrations(db).length) {
      preMigrationBackup(pendingMigrations(db));
    }
    runMigrations(db);
    db.transaction(() => {
      if (isFreshDatabase && !alreadySeeded) {
        runSqlFile(db, 'seed.sql');
      } else if (!hadTagsTable && !alreadySeeded) {
        ensureDefaultTagsSeeded(db);
      }
      db.prepare("INSERT OR IGNORE INTO app_settings (key, value) VALUES ('seed_completed', '1')").run();
    })();
  } finally {
    suppressWriteHook = false;
  }
}

// Main Logic
export function initDatabase() {
  if (dbInstance) {
    return dbInstance;
  }

  const dbPath = resolveDatabasePath();
  // Cofre presente e BD fechada: nunca abrir/criar a BD em claro.
  if (isVaultPresent(dbPath)) throw vaultLockedError();
  ensureDirectoryExists(dbPath);
  restrictPermissions(path.dirname(dbPath), 0o700);
  // Crash a meio de um restauro (BD movida para rollback, nova ainda não
  // no sítio): repor a anterior em vez de criar uma BD vazia.
  const rollbackPath = `${dbPath}.pre-restore-rollback`;
  if (!fs.existsSync(dbPath) && fs.existsSync(rollbackPath)) {
    fs.renameSync(rollbackPath, dbPath);
    restrictPermissions(dbPath, 0o600);
    console.error('[Finanças] Restauro interrompido detetado: base de dados anterior reposta.');
  }

  if (fs.existsSync(dbPath)) {
    try {
      fs.accessSync(dbPath, fs.constants.W_OK);
      fs.accessSync(path.dirname(dbPath), fs.constants.W_OK);
    } catch {
      console.error('[Finanças] AVISO: a base de dados não é gravável por este utilizador (permissões do volume). Atualiza a app e recria o contentor para o entrypoint corrigir o ownership. Os dados não foram perdidos.');
    }
  }
  const db = wrapDatabaseWrites(new Database(dbPath));
  restrictPermissions(dbPath, 0o600);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  // WAL/SHM nascem com o journal: restringir depois de existirem.
  hardenSensitivePaths(dbPath);
  applySchemaAndSeed(db, (versions) => {
    const backupPath = `${dbPath}.pre-v${Math.max(...versions)}.bak`;
    const buffer = normalizeDatabaseBuffer(db.serialize());
    validateDatabaseBuffer(buffer);
    fs.writeFileSync(backupPath, buffer, { mode: 0o600 });
    restrictPermissions(backupPath, 0o600);
    console.error(`[Finanças] Backup pré-migração guardado: ${backupPath}`);
  });

  memoryMode = false;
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
  memoryMode = false;
}

export function isDatabaseOpen() {
  return Boolean(dbInstance);
}

export function isMemoryDatabase() {
  return Boolean(dbInstance) && memoryMode;
}

export function registerDatabaseWriteHook(hook) {
  writeHook = hook;
}

// Snapshot autónomo da BD. Os bytes 18/19 do cabeçalho SQLite indicam o
// formato de journal (2 = WAL); um buffer solto não tem ficheiro -wal, por
// isso normaliza para 1 (rollback) — o conteúdo serializado já inclui
// tudo o que estava no WAL.
export function normalizeDatabaseBuffer(buffer) {
  const copy = Buffer.from(buffer);
  if (copy.length > 19 && copy[18] === 2) copy[18] = 1;
  if (copy.length > 19 && copy[19] === 2) copy[19] = 1;
  return copy;
}

export function serializeDatabase() {
  return normalizeDatabaseBuffer(getDatabase().serialize());
}

export function checkpointDatabase() {
  if (dbInstance && !memoryMode) {
    try { dbInstance.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* sem WAL */ }
  }
}

// Abre a BD desencriptada só em memória (modo Cofre). Migrações e seed
// correm como no modo ficheiro; quem chama persiste depois do unlock.
export function initMemoryDatabase(buffer) {
  closeDatabase();
  const db = wrapDatabaseWrites(new Database(normalizeDatabaseBuffer(buffer)));
  try {
    db.pragma('foreign_keys = ON');
    applySchemaAndSeed(db);
  } catch (error) {
    db.close();
    throw error;
  }
  memoryMode = true;
  dbInstance = db;
  return dbInstance;
}

// Valida um buffer SQLite sem tocar na BD viva: integridade + tabelas base.
export function validateDatabaseBuffer(buffer) {
  if (!Buffer.isBuffer(buffer)
    || !buffer.subarray(0, 16).toString('utf-8').startsWith('SQLite format 3')) {
    throw new Error('O ficheiro não é uma base de dados SQLite válida.');
  }
  const db = new Database(normalizeDatabaseBuffer(buffer));
  try {
    const integrity = db.pragma('integrity_check');
    if (!integrity.length || integrity[0].integrity_check !== 'ok') {
      throw new Error('A base de dados falhou a verificação de integridade.');
    }
    const tables = new Set(
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name)
    );
    for (const required of ['accounts', 'transactions']) {
      if (!tables.has(required)) {
        throw new Error('A base de dados não tem a estrutura esperada da app.');
      }
    }
    const allowedTriggers = new Set([
      'trg_tx_confidence_range_insert', 'trg_tx_confidence_range_update',
      'trg_tx_links_allocated_cap_insert', 'trg_tx_links_allocated_cap_update'
    ]);
    const unexpected = db.prepare(
      "SELECT name FROM sqlite_master WHERE type IN ('trigger', 'view') AND name NOT LIKE 'sqlite_%'"
    ).all().filter((r) => !allowedTriggers.has(r.name));
    if (unexpected.length) throw new Error('A base de dados contém triggers/views inesperados.');
    const requiredColumns = {
      accounts: ['id', 'name', 'type'],
      transactions: ['id', 'account_id', 'date', 'amount', 'description', 'type']
    };
    for (const [table, columns] of Object.entries(requiredColumns)) {
      const present = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((r) => r.name));
      if (columns.some((column) => !present.has(column))) {
        throw new Error('A base de dados não tem as colunas esperadas da app.');
      }
    }
    // Órfãos legados em linked_transaction_id são tolerados aqui: a
    // migração v3 reporta-os no backfill sem criar link nem apagar dados.
    const brokenRefs = db.pragma('foreign_key_check').filter((row) => {
      if (row.table !== 'transactions') return true;
      const fk = db.prepare('PRAGMA foreign_key_list(transactions)').all()
        .find((entry) => entry.id === row.fkid);
      return fk?.from !== 'linked_transaction_id';
    });
    if (brokenRefs.length) {
      throw new Error('A base de dados tem referências quebradas.');
    }
    return {
      accounts: db.prepare('SELECT COUNT(*) AS n FROM accounts').get().n,
      transactions: db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n
    };
  } finally {
    db.close();
  }
}
