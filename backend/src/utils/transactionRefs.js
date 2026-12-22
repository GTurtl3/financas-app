// Referências FK para movimentos: ao apagar um movimento, o SQLite faz
// SET NULL nestas colunas. Para o undo repor o estado, o snapshot guarda
// quem apontava para ele e a reposição só escreve onde continua NULL
// (nunca sobrescreve uma ligação nova feita entretanto).

// --- Tabelas/colunas que apontam para transactions(id) ---
export const TRANSACTION_REF_COLUMNS = [
  ['transactions', 'linked_transaction_id'],
  ['debts', 'transaction_id'],
  ['debt_settlements', 'transaction_id'],
  ['bills', 'paid_transaction_id'],
  ['recurring_payments', 'last_transaction_id'],
  ['goal_contributions', 'transaction_id'],
  ['loan_payments', 'transaction_id'],
  ['import_quarantine', 'matched_transaction_id']
];

function tableExists(db, table) {
  return Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
}

// --- Snapshot antes do delete ---
export function snapshotTransactionRefs(db, transactionIds) {
  const ids = [...new Set(transactionIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))];
  if (!ids.length) return [];
  const placeholders = ids.map(() => '?').join(', ');
  const refs = [];
  for (const [table, column] of TRANSACTION_REF_COLUMNS) {
    if (!tableExists(db, table)) continue;
    const rows = db.prepare(
      `SELECT id AS row_id, ${column} AS transaction_id FROM ${table} WHERE ${column} IN (${placeholders})`
    ).all(...ids);
    for (const row of rows) refs.push({ table, column, row_id: row.row_id, transaction_id: row.transaction_id });
  }
  return refs;
}

// --- Reposição condicional no undo ---
// idMap: id antigo -> id novo (quando o undo recria com id diferente).
// Sem entrada no mapa, usa o id original se o movimento existir outra vez.
export function restoreTransactionRefs(db, refs, idMap = new Map()) {
  let restored = 0;
  for (const ref of refs || []) {
    const allowed = TRANSACTION_REF_COLUMNS.some(([t, c]) => t === ref.table && c === ref.column);
    if (!allowed) continue;
    const newId = idMap.get(ref.transaction_id)
      ?? (db.prepare('SELECT id FROM transactions WHERE id = ?').get(ref.transaction_id) ? ref.transaction_id : null);
    if (!newId) continue;
    const result = db.prepare(
      `UPDATE ${ref.table} SET ${ref.column} = ? WHERE id = ? AND ${ref.column} IS NULL`
    ).run(newId, ref.row_id);
    restored += result.changes;
  }
  return restored;
}
