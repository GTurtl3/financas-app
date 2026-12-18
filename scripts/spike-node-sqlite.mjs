// Spike node:sqlite (PR5): compatibilidade com a API better-sqlite3 usada
// e performance grosseira. Uso: node scripts/spike-node-sqlite.mjs
// Não migra nada — só mede. Ver docs/node-sqlite-spike.md (+ .pt.md).
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';

const ROWS = 20000;

function bench(label, run) {
  const start = performance.now();
  const result = run();
  console.log(`${label}: ${(performance.now() - start).toFixed(1)} ms`, result ?? '');
}

function exercise(db, label) {
  db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT, n INTEGER)');
  const insert = db.prepare('INSERT INTO t (v, n) VALUES (?, ?)');
  bench(`${label} insert ${ROWS} (tx manual)`, () => {
    db.exec('BEGIN');
    for (let i = 0; i < ROWS; i += 1) insert.run(`linha-${i}`, i);
    db.exec('COMMIT');
  });
  bench(`${label} select all`, () => db.prepare('SELECT * FROM t').all().length);
  bench(`${label} select get`, () => db.prepare('SELECT * FROM t WHERE id = ?').get(ROWS).v);
}

// --- node:sqlite ---
console.log(`Node ${process.version}`);
const native = new DatabaseSync(':memory:');
exercise(native, 'node:sqlite');
console.log('node:sqlite serialize:', typeof native.serialize, native.serialize().length, 'bytes');
const restored = new DatabaseSync(':memory:');
restored.deserialize(native.serialize());
console.log('node:sqlite deserialize rows:', restored.prepare('SELECT COUNT(*) AS c FROM t').get().c);
for (const api of ['pragma', 'transaction', 'backup']) {
  console.log(`node:sqlite db.${api}:`, typeof native[api]);
}

// --- better-sqlite3 (se instalado no backend) ---
try {
  const require = createRequire(new URL('../backend/package.json', import.meta.url));
  const BetterSqlite3 = require('better-sqlite3');
  const current = new BetterSqlite3(':memory:');
  exercise(current, 'better-sqlite3');
  for (const api of ['pragma', 'transaction', 'backup', 'serialize']) {
    console.log(`better-sqlite3 db.${api}:`, typeof current[api]);
  }
} catch (error) {
  console.log('better-sqlite3 indisponível:', error.message);
}
