// Imports
import { getDatabase } from '../db/database.js';
import { createHttpError } from '../utils/validation.js';
import { normalizeText } from '../utils/merchant.js';

// Limpeza assistida a partir do diagnóstico: nada é apagado/fundido
// automaticamente. Cada ação exige confirmação do utilizador, guarda
// snapshot em auditoria e pode ser desfeita.

// Tabelas que apontam para uma conta / pessoa e têm de acompanhar a fusão.
const ACCOUNT_TABLES = [
  'transactions', 'import_quarantine', 'categorization_rules',
  'recurring_payments', 'bills', 'savings_goals', 'investment_positions', 'loans'
];
const PERSON_TABLES = [
  'transactions', 'categorization_rules', 'recurring_payments', 'bills',
  'debts', 'debt_settlements'
];

function tableExists(db, table) {
  return Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
}

function idsIn(db, table, column, value) {
  if (!tableExists(db, table)) return [];
  return db.prepare(`SELECT id FROM ${table} WHERE ${column} = ?`).all(value).map((r) => r.id);
}

function moveIds(db, table, column, ids, value) {
  if (!ids.length || !tableExists(db, table)) return;
  const stmt = db.prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`);
  for (const id of ids) stmt.run(value, id);
}

function audit(db, action, entity, entityId, details) {
  const result = db.prepare('INSERT INTO audit_log (action, entity, entity_id, details) VALUES (?, ?, ?, ?)')
    .run(action, entity, entityId, JSON.stringify(details));
  return Number(result.lastInsertRowid);
}

// --- Relatório de limpeza (só leitura) ---
function accountOverlaps(db) {
  const accounts = db.prepare('SELECT * FROM accounts ORDER BY id').all();
  const txByAccount = new Map(accounts.map((a) => [a.id, new Map()]));
  for (const tx of db.prepare('SELECT account_id, date, amount, description FROM transactions').all()) {
    const map = txByAccount.get(tx.account_id);
    if (!map) continue;
    const key = `${tx.date}|${tx.amount}|${normalizeText(tx.description)}`;
    map.set(key, (map.get(key) || 0) + 1);
  }
  const overlaps = [];
  for (let i = 0; i < accounts.length; i += 1) {
    for (let j = i + 1; j < accounts.length; j += 1) {
      const a = accounts[i]; const b = accounts[j];
      if (a.currency !== b.currency) continue;
      const mapA = txByAccount.get(a.id); const mapB = txByAccount.get(b.id);
      const totalA = [...mapA.values()].reduce((n, c) => n + c, 0);
      const totalB = [...mapB.values()].reduce((n, c) => n + c, 0);
      if (!totalA || !totalB) continue;
      let shared = 0;
      for (const [key, count] of mapA) shared += Math.min(count, mapB.get(key) || 0);
      const smaller = Math.min(totalA, totalB);
      if (shared < 3 || shared / smaller < 0.5) continue;
      const [source, target] = totalA <= totalB ? [a, b] : [b, a];
      overlaps.push({
        source_id: source.id, source_name: source.name,
        target_id: target.id, target_name: target.name,
        source_transactions: Math.min(totalA, totalB),
        target_transactions: Math.max(totalA, totalB),
        shared_transactions: shared,
        overlap_percent: Math.round((shared / smaller) * 100)
      });
    }
  }
  return overlaps.sort((x, y) => y.overlap_percent - x.overlap_percent);
}

function ruleOutcomeKey(rule, tagIds) {
  return [rule.category_id || '', rule.person_id || '', rule.auto_type || '', [...tagIds].sort((a, b) => a - b).join(',')].join('|');
}

function duplicateRules(db) {
  const rules = db.prepare('SELECT * FROM categorization_rules ORDER BY priority, id').all();
  const tagsByRule = new Map();
  for (const row of db.prepare('SELECT rule_id, tag_id FROM categorization_rule_tags').all()) {
    if (!tagsByRule.has(row.rule_id)) tagsByRule.set(row.rule_id, []);
    tagsByRule.get(row.rule_id).push(row.tag_id);
  }
  const groups = new Map();
  for (const rule of rules) {
    const key = `${normalizeText(rule.keyword)}|${rule.match_type}|${rule.account_id || ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ ...rule, tag_ids: tagsByRule.get(rule.id) || [] });
  }
  const duplicates = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const outcomes = new Set(group.map((r) => ruleOutcomeKey(r, r.tag_ids)));
    duplicates.push({
      keyword: group[0].keyword,
      match_type: group[0].match_type,
      account_id: group[0].account_id,
      conflict: outcomes.size > 1,
      keep_id: group[0].id,
      delete_ids: group.slice(1).map((r) => r.id),
      rule_ids: group.map((r) => r.id)
    });
  }
  return duplicates.sort((a, b) => Number(b.conflict) - Number(a.conflict) || b.rule_ids.length - a.rule_ids.length);
}

function duplicatePeople(db) {
  const people = db.prepare('SELECT * FROM people ORDER BY id').all();
  const counts = new Map(db.prepare(
    'SELECT person_id, COUNT(*) AS n FROM transactions WHERE person_id IS NOT NULL GROUP BY person_id'
  ).all().map((r) => [r.person_id, r.n]));
  const groups = new Map();
  for (const person of people) {
    const key = normalizeText(person.name);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ ...person, transactions: counts.get(person.id) || 0 });
  }
  const duplicates = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const sorted = [...group].sort((a, b) => b.transactions - a.transactions || a.id - b.id);
    duplicates.push({
      name: sorted[0].name,
      target_id: sorted[0].id,
      source_ids: sorted.slice(1).map((p) => p.id),
      people: sorted.map((p) => ({ id: p.id, name: p.name, type: p.type, transactions: p.transactions }))
    });
  }
  return duplicates;
}

function exactDuplicateGroups(db) {
  const groups = new Map();
  for (const tx of db.prepare('SELECT * FROM transactions ORDER BY id').all()) {
    const key = `${tx.account_id}|${tx.date}|${tx.amount}|${normalizeText(tx.description)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tx);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

export function getCleanupReport() {
  const db = getDatabase();
  const exact = exactDuplicateGroups(db);
  return {
    account_overlaps: accountOverlaps(db),
    duplicate_rules: duplicateRules(db).slice(0, 100),
    duplicate_people: duplicatePeople(db).slice(0, 100),
    exact_duplicates: {
      groups: exact.length,
      removable: exact.reduce((n, g) => n + g.length - 1, 0)
    },
    totals: {
      rules: db.prepare('SELECT COUNT(*) AS n FROM categorization_rules').get().n,
      people: db.prepare('SELECT COUNT(*) AS n FROM people').get().n
    }
  };
}

// --- Fundir contas ---
export function mergeAccounts(payload = {}) {
  const sourceId = Number(payload.source_id);
  const targetId = Number(payload.target_id);
  if (!sourceId || !targetId || sourceId === targetId) throw createHttpError(400, 'Escolhe duas contas diferentes.');
  const db = getDatabase();
  const source = db.prepare('SELECT * FROM accounts WHERE id = ?').get(sourceId);
  const target = db.prepare('SELECT * FROM accounts WHERE id = ?').get(targetId);
  if (!source || !target) throw createHttpError(404, 'Conta não encontrada.');
  if (source.currency !== target.currency) throw createHttpError(400, 'Só é possível fundir contas na mesma moeda.');
  const moved = {};
  for (const table of ACCOUNT_TABLES) moved[table] = idsIn(db, table, 'account_id', sourceId);
  if (payload.expected_source_transactions !== undefined
    && Number(payload.expected_source_transactions) !== moved.transactions.length) {
    throw createHttpError(409, 'A conta mudou entretanto. Atualiza o relatório e tenta outra vez.');
  }
  const addBalance = payload.balance_mode === 'add';
  return db.transaction(() => {
    for (const table of ACCOUNT_TABLES) moveIds(db, table, 'account_id', moved[table], targetId);
    if (addBalance && source.initial_balance) {
      db.prepare('UPDATE accounts SET initial_balance = initial_balance + ? WHERE id = ?')
        .run(source.initial_balance, targetId);
    }
    db.prepare('DELETE FROM accounts WHERE id = ?').run(sourceId);
    const batchId = audit(db, 'ACCOUNT_MERGE', 'account', targetId, {
      source, target_id: targetId, moved, balance_added: addBalance ? source.initial_balance : 0
    });
    return { merged: true, batch_id: batchId, moved_transactions: moved.transactions.length };
  })();
}

// --- Fundir pessoas/entidades ---
export function mergePeople(payload = {}) {
  const sourceId = Number(payload.source_id);
  const targetId = Number(payload.target_id);
  if (!sourceId || !targetId || sourceId === targetId) throw createHttpError(400, 'Escolhe dois perfis diferentes.');
  const db = getDatabase();
  const source = db.prepare('SELECT * FROM people WHERE id = ?').get(sourceId);
  const target = db.prepare('SELECT * FROM people WHERE id = ?').get(targetId);
  if (!source || !target) throw createHttpError(404, 'Perfil não encontrado.');
  const moved = {};
  for (const table of PERSON_TABLES) moved[table] = idsIn(db, table, 'person_id', sourceId);
  return db.transaction(() => {
    for (const table of PERSON_TABLES) moveIds(db, table, 'person_id', moved[table], targetId);
    const keywords = [...new Set([target.match_keywords, source.match_keywords, source.name]
      .flatMap((v) => String(v || '').split(',').map((k) => k.trim()).filter(Boolean)))].join(', ');
    db.prepare('UPDATE people SET match_keywords = ? WHERE id = ?').run(keywords || null, targetId);
    db.prepare('DELETE FROM people WHERE id = ?').run(sourceId);
    const batchId = audit(db, 'PEOPLE_MERGE', 'person', targetId, {
      source, target_id: targetId, target_keywords: target.match_keywords, moved
    });
    return { merged: true, batch_id: batchId, moved_transactions: moved.transactions.length };
  })();
}

// --- Limpar regras duplicadas (só grupos sem conflito, salvo confirmação) ---
export function cleanupRules(payload = {}) {
  const items = Array.isArray(payload.items) ? payload.items.slice(0, 200) : [];
  if (!items.length) throw createHttpError(400, 'Seleciona pelo menos um grupo de regras.');
  const db = getDatabase();
  const report = new Map(duplicateRules(db).map((g) => [g.keep_id, g]));
  return db.transaction(() => {
    const snapshot = [];
    for (const item of items) {
      const group = report.get(Number(item.keep_id));
      if (!group) throw createHttpError(409, 'As regras mudaram entretanto. Atualiza o relatório.');
      if (group.conflict && !payload.allow_conflicts) {
        throw createHttpError(400, 'Há regras com resultados diferentes. Revê o conflito antes de limpar.');
      }
      for (const id of group.delete_ids) {
        const rule = db.prepare('SELECT * FROM categorization_rules WHERE id = ?').get(id);
        if (!rule) continue;
        snapshot.push({
          ...rule,
          tag_ids: db.prepare('SELECT tag_id FROM categorization_rule_tags WHERE rule_id = ?').all(id).map((r) => r.tag_id)
        });
      }
    }
    for (const rule of snapshot) db.prepare('DELETE FROM categorization_rules WHERE id = ?').run(rule.id);
    const batchId = audit(db, 'RULE_CLEANUP', 'categorization_rule', null, { snapshot });
    return { deleted: snapshot.length, batch_id: batchId };
  })();
}

// --- Duplicados exatos em lote (confirmação + contagem esperada) ---
export function resolveExactDuplicates(payload = {}) {
  if (!payload.confirm) throw createHttpError(400, 'Confirma a remoção dos duplicados exatos.');
  const db = getDatabase();
  const groups = exactDuplicateGroups(db);
  const removable = groups.reduce((n, g) => n + g.length - 1, 0);
  if (payload.expected_removable !== undefined && Number(payload.expected_removable) !== removable) {
    throw createHttpError(409, 'Os duplicados mudaram entretanto. Atualiza o relatório e tenta outra vez.');
  }
  if (!removable) return { deleted: 0, batch_id: null };
  if (removable > 5000) throw createHttpError(400, 'Demasiados duplicados para um lote.');
  const tagsByTx = new Map();
  for (const row of db.prepare('SELECT transaction_id, tag_id FROM transaction_tags').all()) {
    if (!tagsByTx.has(row.transaction_id)) tagsByTx.set(row.transaction_id, []);
    tagsByTx.get(row.transaction_id).push(row.tag_id);
  }
  const richness = (tx) => (tx.category_id ? 2 : 0) + (tx.person_id ? 1 : 0)
    + (tagsByTx.get(tx.id)?.length || 0) + (tx.notes ? 1 : 0);
  const snapshot = [];
  for (const group of groups) {
    const sorted = [...group].sort((a, b) => richness(b) - richness(a) || a.id - b.id);
    for (const tx of sorted.slice(1)) snapshot.push({ ...tx, tag_ids: tagsByTx.get(tx.id) || [], keep_id: sorted[0].id });
  }
  return db.transaction(() => {
    for (const tx of snapshot) db.prepare('DELETE FROM transactions WHERE id = ?').run(tx.id);
    const batchId = audit(db, 'DUPLICATE_DELETE', 'transaction', null, { snapshot, exact_batch: true });
    return { deleted: snapshot.length, batch_id: batchId };
  })();
}

// --- Desfazer ações de limpeza ---
export function undoCleanupAction(batchId) {
  const db = getDatabase();
  const entry = db.prepare('SELECT * FROM audit_log WHERE id = ?').get(Number(batchId));
  if (!entry || entry.undone_at || !['ACCOUNT_MERGE', 'PEOPLE_MERGE', 'RULE_CLEANUP'].includes(entry.action)) {
    throw createHttpError(400, 'Esta ação não pode ser desfeita.');
  }
  const details = JSON.parse(entry.details || '{}');
  return db.transaction(() => {
    if (entry.action === 'ACCOUNT_MERGE') {
      const s = details.source;
      if (!db.prepare('SELECT id FROM accounts WHERE id = ?').get(s.id)) {
        db.prepare(`INSERT INTO accounts (id, name, type, parser_type, initial_balance, currency, is_active, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`)
          .run(s.id, s.name, s.type, s.parser_type, s.initial_balance, s.currency, s.is_active, s.created_at || null);
      }
      for (const table of ACCOUNT_TABLES) moveIds(db, table, 'account_id', details.moved?.[table] || [], s.id);
      if (details.balance_added) {
        db.prepare('UPDATE accounts SET initial_balance = initial_balance - ? WHERE id = ?')
          .run(details.balance_added, details.target_id);
      }
    } else if (entry.action === 'PEOPLE_MERGE') {
      const s = details.source;
      if (!db.prepare('SELECT id FROM people WHERE id = ?').get(s.id)) {
        db.prepare(`INSERT INTO people (id, name, type, match_keywords, notes, created_at)
          VALUES (?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`)
          .run(s.id, s.name, s.type, s.match_keywords, s.notes, s.created_at || null);
      }
      for (const table of PERSON_TABLES) moveIds(db, table, 'person_id', details.moved?.[table] || [], s.id);
      db.prepare('UPDATE people SET match_keywords = ? WHERE id = ?').run(details.target_keywords ?? null, details.target_id);
    } else {
      for (const rule of details.snapshot || []) {
        if (db.prepare('SELECT id FROM categorization_rules WHERE id = ?').get(rule.id)) continue;
        db.prepare(`INSERT INTO categorization_rules
          (id, keyword, match_type, category_id, person_id, auto_type, account_id, priority, is_active, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`)
          .run(rule.id, rule.keyword, rule.match_type, rule.category_id, rule.person_id,
            rule.auto_type, rule.account_id, rule.priority, rule.is_active, rule.created_at || null);
        for (const tagId of rule.tag_ids || []) {
          db.prepare('INSERT OR IGNORE INTO categorization_rule_tags (rule_id, tag_id) VALUES (?, ?)').run(rule.id, tagId);
        }
      }
    }
    db.prepare("UPDATE audit_log SET undone_at = datetime('now') WHERE id = ?").run(entry.id);
    return { undone: true, batch_id: entry.id };
  })();
}
