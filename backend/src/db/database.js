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