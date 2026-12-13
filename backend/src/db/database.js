// Imports
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

// Variables
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
let dbInstance = null;

// Helper Methods
function resolveDatabasePath() {
  const configuredPath = process.env.DB_PATH || '../data/financas.sqlite';
  return path.resolve(process.cwd(), configuredPath);
}

function ensureDirectoryExists(filePath) {
  const directory = path.dirname(filePath);
  if (!fs.existsSync(directory)) {
    fs.mkdirSync(directory, { recursive: true });
  }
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

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  runSqlFile(db, 'schema.sql');
  ensurePeopleTypeColumn(db);
  ensureTransactionPersonIdColumn(db);

  if (!isDatabaseSeeded(db)) {
    runSqlFile(db, 'seed.sql');
  }

  dbInstance = db;
  return dbInstance;
}

export function getDatabase() {
  if (!dbInstance) {
    return initDatabase();
  }
  return dbInstance;
}