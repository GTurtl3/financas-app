// Imports
import { getDatabase } from '../db/database.js';
import { createHttpError } from '../utils/validation.js';
import { normalizeText } from '../utils/merchant.js';
import { similarPairs } from '../utils/nameMatch.js';
import { restoreTransactionRefs, snapshotTransactionRefs } from '../utils/transactionRefs.js';

// Limpeza assistida a partir do diagnóstico: nada é apagado/fundido
// automaticamente. Cada ação exige confirmação do utilizador, guarda
// snapshot em auditoria e pode ser desfeita.

// Tabelas que apontam para uma conta / pessoa e têm de acompanhar a fusão.
const ACCOUNT_TABLES = [
  'transactions', 'import_quarantine', 'categorization_rules',
  'recurring_payments', 'bills', 'savings_goals', 'investment_positions', 'loans',
  'account_balance_checkpoints'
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
  const bump = table === 'transactions'
    ? ", updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now')" : '';
  const stmt = db.prepare(`UPDATE ${table} SET ${column} = ?${bump} WHERE id = ?`);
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

// Regras que não correspondem a nenhum movimento (ex.: aprendidas de
// contrapartes únicas). Limpeza segura: confirmação + snapshot + undo.
function unusedRules(db) {
  const transactions = db.prepare('SELECT account_id, description FROM transactions').all()
    .map((tx) => ({ account_id: tx.account_id, text: normalizeText(tx.description) }));
  return db.prepare('SELECT * FROM categorization_rules ORDER BY id').all().filter((rule) => {
    const keyword = normalizeText(rule.keyword);
    if (!keyword) return true;
    return !transactions.some((tx) => {
      if (rule.account_id && rule.account_id !== tx.account_id) return false;
      if (rule.match_type === 'EXACT') return tx.text === keyword;
      if (rule.match_type === 'STARTS_WITH') return tx.text.startsWith(keyword);
      return tx.text.includes(keyword);
    });
  });
}

function duplicatePeople(db) {
  const people = db.prepare('SELECT * FROM people ORDER BY id').all();
  const counts = new Map(db.prepare(
    'SELECT person_id, COUNT(*) AS n FROM transactions WHERE person_id IS NOT NULL GROUP BY person_id'
  ).all().map((r) => [r.person_id, r.n]));
  const withCounts = people.map((person) => ({ ...person, transactions: counts.get(person.id) || 0 }));
  return similarPairs(withCounts, {
    minScore: 0.85,
    conflictOf: (a, b) => a.type !== b.type
  }).map(({ a, b, score, kind, conflict }) => {
    const sorted = [a, b].sort((x, y) => y.transactions - x.transactions || x.id - y.id);
    return {
      name: sorted[0].name,
      target_id: sorted[0].id,
      source_ids: [sorted[1].id],
      similarity: score,
      similarity_kind: kind,
      conflict,
      people: sorted.map((person) => ({ id: person.id, name: person.name, type: person.type, transactions: person.transactions }))
    };
  });
}

function duplicateNamed(db, table, countSql, conflictOf) {
  const items = db.prepare(`SELECT * FROM ${table} ORDER BY id`).all();
  const counts = new Map(db.prepare(countSql).all().map((r) => [r.ref_id, r.n]));
  const withCounts = items.map((item) => ({ ...item, transactions: counts.get(item.id) || 0 }));
  return similarPairs(withCounts, { minScore: 0.85, conflictOf })
    .map(({ a, b, score, kind, conflict }) => {
      const sorted = [a, b].sort((x, y) => y.transactions - x.transactions || x.id - y.id);
      return {
        name: sorted[0].name,
        target_id: sorted[0].id,
        source_ids: [sorted[1].id],
        similarity: score,
        similarity_kind: kind,
        conflict,
        items: sorted.map((item) => ({ id: item.id, name: item.name, type: item.type || null, transactions: item.transactions }))
      };
    });
}

function duplicateCategories(db) {
  const budgetCategories = new Set(db.prepare(
    'SELECT category_id FROM budgets WHERE category_id IS NOT NULL').all().map((r) => r.category_id));
  return duplicateNamed(db, 'categories',
    'SELECT category_id AS ref_id, COUNT(*) AS n FROM transactions WHERE category_id IS NOT NULL GROUP BY category_id',
    (a, b) => (a.type !== b.type && a.type !== 'BOTH' && b.type !== 'BOTH')
      || (budgetCategories.has(a.id) && budgetCategories.has(b.id)));
}

function duplicateTags(db) {
  const budgetTags = new Set(db.prepare(
    'SELECT tag_id FROM budgets WHERE tag_id IS NOT NULL').all().map((r) => r.tag_id));
  return duplicateNamed(db, 'tags',
    'SELECT tag_id AS ref_id, COUNT(*) AS n FROM transaction_tags GROUP BY tag_id',
    (a, b) => budgetTags.has(a.id) && budgetTags.has(b.id));
}

function similarAccounts(db) {
  return duplicateNamed(db, 'accounts',
    'SELECT account_id AS ref_id, COUNT(*) AS n FROM transactions GROUP BY account_id',
    (a, b) => a.currency !== b.currency);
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
    unused_rules: (() => { const unused = unusedRules(db); return { count: unused.length, sample: unused.slice(0, 10).map((r) => r.keyword) }; })(),
    duplicate_people: duplicatePeople(db).slice(0, 100),
    duplicate_categories: duplicateCategories(db).slice(0, 100),
    duplicate_tags: duplicateTags(db).slice(0, 100),
    similar_accounts: similarAccounts(db).slice(0, 100),
    exact_duplicates: {
      groups: exact.length,
      removable: exact.reduce((n, g) => n + g.length - 1, 0)
    },
    totals: {
      rules: db.prepare('SELECT COUNT(*) AS n FROM categorization_rules').get().n,
      people: db.prepare('SELECT COUNT(*) AS n FROM people').get().n,
      categories: db.prepare('SELECT COUNT(*) AS n FROM categories').get().n,
      tags: db.prepare('SELECT COUNT(*) AS n FROM tags').get().n,
      accounts: db.prepare('SELECT COUNT(*) AS n FROM accounts').get().n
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
  // Com saldo de extrato numa das contas, o extrato do destino deixaria de
  // corresponder ao conjunto fundido (perdia/duplicava movimentos da origem).
  // Limpar o extrato faz o saldo cair para inicial+movimentos (verdadeiro);
  // o snapshot no audit permite ao undo repor extrato de origem e destino.
  const targetStatement = {
    statement_balance: target.statement_balance ?? null,
    statement_balance_date: target.statement_balance_date ?? null,
    statement_balance_max_tx_id: target.statement_balance_max_tx_id ?? null
  };
  const hadStatement = source.statement_balance != null || target.statement_balance != null;
  return db.transaction(() => {
    for (const table of ACCOUNT_TABLES) moveIds(db, table, 'account_id', moved[table], targetId);
    if (hadStatement) {
      db.prepare(`UPDATE accounts SET statement_balance = NULL, statement_balance_date = NULL,
        statement_balance_max_tx_id = NULL WHERE id = ?`).run(targetId);
    }
    if (addBalance && source.initial_balance) {
      db.prepare('UPDATE accounts SET initial_balance = initial_balance + ? WHERE id = ?')
        .run(source.initial_balance, targetId);
    }
    db.prepare('DELETE FROM accounts WHERE id = ?').run(sourceId);
    const batchId = audit(db, 'ACCOUNT_MERGE', 'account', targetId, {
      source, target_id: targetId, moved, balance_added: addBalance ? source.initial_balance : 0,
      target_statement: targetStatement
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
  if (source.type !== target.type) {
    throw createHttpError(400, 'Conflito: perfis de tipos diferentes (pessoa vs entidade). Revê antes de fundir.');
  }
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

// --- Fundir categorias/tags duplicadas (conflitos bloqueados, undo) ---
const CATEGORY_TABLES = ['transactions', 'categorization_rules', 'recurring_payments', 'bills', 'budgets'];
const TAG_TABLES = ['recurring_payments', 'bills', 'budgets'];
const TAG_LINK_TABLES = [
  { table: 'transaction_tags', other: 'transaction_id' },
  { table: 'categorization_rule_tags', other: 'rule_id' }
];

function mergeNamed(payload, { table, label, tables, column, action, conflictCheck, linkTables = [] }) {
  const sourceId = Number(payload.source_id);
  const targetId = Number(payload.target_id);
  if (!sourceId || !targetId || sourceId === targetId) throw createHttpError(400, `Escolhe duas ${label} diferentes.`);
  const db = getDatabase();
  const source = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(sourceId);
  const target = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(targetId);
  if (!source || !target) throw createHttpError(404, 'Registo não encontrado.');
  conflictCheck(db, source, target);
  const moved = {};
  for (const t of tables) moved[t] = idsIn(db, t, column, sourceId);
  const links = {};
  for (const { table: linkTable, other } of linkTables) {
    const sourceLinks = db.prepare(`SELECT ${other} AS other_id FROM ${linkTable} WHERE tag_id = ?`)
      .all(sourceId).map((r) => r.other_id);
    const targetLinks = new Set(db.prepare(`SELECT ${other} AS other_id FROM ${linkTable} WHERE tag_id = ?`)
      .all(targetId).map((r) => r.other_id));
    links[linkTable] = { source: sourceLinks, preexisting_target: sourceLinks.filter((id) => targetLinks.has(id)) };
  }
  return db.transaction(() => {
    for (const t of tables) moveIds(db, t, column, moved[t], targetId);
    for (const { table: linkTable, other } of linkTables) {
      for (const otherId of links[linkTable].source) {
        db.prepare(`INSERT OR IGNORE INTO ${linkTable} (${other}, tag_id) VALUES (?, ?)`).run(otherId, targetId);
      }
      db.prepare(`DELETE FROM ${linkTable} WHERE tag_id = ?`).run(sourceId);
    }
    db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(sourceId);
    const batchId = audit(db, action, table, targetId, { source, target_id: targetId, moved, links });
    return { merged: true, batch_id: batchId, moved_transactions: moved.transactions?.length || links.transaction_tags?.source?.length || 0 };
  })();
}

export function mergeCategories(payload = {}) {
  return mergeNamed(payload, {
    table: 'categories', label: 'categorias', tables: CATEGORY_TABLES, column: 'category_id',
    action: 'CATEGORY_MERGE',
    conflictCheck(db, source, target) {
      if (source.type !== target.type && source.type !== 'BOTH' && target.type !== 'BOTH') {
        throw createHttpError(400, 'Conflito: categorias de tipos diferentes. Revê antes de fundir.');
      }
      const budgets = db.prepare('SELECT COUNT(*) AS n FROM budgets WHERE category_id IN (?, ?)').get(source.id, target.id).n;
      if (budgets > 1) throw createHttpError(400, 'Conflito: ambas as categorias têm orçamento. Revê antes de fundir.');
    }
  });
}

export function mergeTags(payload = {}) {
  return mergeNamed(payload, {
    table: 'tags', label: 'tags', tables: TAG_TABLES, column: 'tag_id',
    action: 'TAG_MERGE', linkTables: TAG_LINK_TABLES,
    conflictCheck(db, source, target) {
      const budgets = db.prepare('SELECT COUNT(*) AS n FROM budgets WHERE tag_id IN (?, ?)').get(source.id, target.id).n;
      if (budgets > 1) throw createHttpError(400, 'Conflito: ambas as tags têm orçamento. Revê antes de fundir.');
    }
  });
}

// --- Limpar regras duplicadas (só grupos sem conflito, salvo confirmação) ---
export function cleanupRules(payload = {}) {
  const db = getDatabase();
  if (payload.unused) {
    if (!payload.confirm) throw createHttpError(400, 'Confirma a remoção das regras sem uso.');
    const unused = unusedRules(db);
    if (payload.expected_count !== undefined && Number(payload.expected_count) !== unused.length) {
      throw createHttpError(409, 'As regras mudaram entretanto. Atualiza o relatório.');
    }
    if (!unused.length) return { deleted: 0, batch_id: null };
    return db.transaction(() => {
      const snapshot = unused.map((rule) => ({
        ...rule,
        tag_ids: db.prepare('SELECT tag_id FROM categorization_rule_tags WHERE rule_id = ?').all(rule.id).map((r) => r.tag_id)
      }));
      for (const rule of snapshot) db.prepare('DELETE FROM categorization_rules WHERE id = ?').run(rule.id);
      const batchId = audit(db, 'RULE_CLEANUP', 'categorization_rule', null, { snapshot, unused: true });
      return { deleted: snapshot.length, batch_id: batchId };
    })();
  }
  if (Array.isArray(payload.items) && payload.items.length > 200) {
    throw createHttpError(400, 'Máximo de 200 itens por lote.');
  }
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (!items.length) throw createHttpError(400, 'Seleciona pelo menos um grupo de regras.');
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
  const refs = snapshotTransactionRefs(db, snapshot.map((tx) => tx.id));
  for (const tx of snapshot) tx.refs = refs.filter((ref) => ref.transaction_id === tx.id);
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
  if (!entry || entry.undone_at || !['ACCOUNT_MERGE', 'PEOPLE_MERGE', 'RULE_CLEANUP', 'CATEGORY_MERGE', 'TAG_MERGE', 'DUPLICATE_DELETE'].includes(entry.action)) {
    throw createHttpError(400, 'Esta ação não pode ser desfeita.');
  }
  const details = JSON.parse(entry.details || '{}');
  return db.transaction(() => {
    if (entry.action === 'ACCOUNT_MERGE') {
      const s = details.source;
      if (!db.prepare('SELECT id FROM accounts WHERE id = ?').get(s.id)) {
        db.prepare(`INSERT INTO accounts (id, name, type, parser_type, initial_balance, currency, is_active, created_at,
            statement_balance, statement_balance_date, statement_balance_max_tx_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), ?, ?, ?)`)
          .run(s.id, s.name, s.type, s.parser_type, s.initial_balance, s.currency, s.is_active, s.created_at || null,
            s.statement_balance ?? null, s.statement_balance_date ?? null, s.statement_balance_max_tx_id ?? null);
      }
      for (const table of ACCOUNT_TABLES) moveIds(db, table, 'account_id', details.moved?.[table] || [], s.id);
      if (details.balance_added) {
        db.prepare('UPDATE accounts SET initial_balance = initial_balance - ? WHERE id = ?')
          .run(details.balance_added, details.target_id);
      }
      if (details.target_statement) {
        const ts = details.target_statement;
        db.prepare(`UPDATE accounts SET statement_balance = ?, statement_balance_date = ?,
          statement_balance_max_tx_id = ? WHERE id = ?`)
          .run(ts.statement_balance ?? null, ts.statement_balance_date ?? null,
            ts.statement_balance_max_tx_id ?? null, details.target_id);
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
    } else if (entry.action === 'CATEGORY_MERGE' || entry.action === 'TAG_MERGE') {
      const isCategory = entry.action === 'CATEGORY_MERGE';
      const table = isCategory ? 'categories' : 'tags';
      const column = isCategory ? 'category_id' : 'tag_id';
      const tables = isCategory ? CATEGORY_TABLES : TAG_TABLES;
      const s = details.source;
      if (!db.prepare(`SELECT id FROM ${table} WHERE id = ?`).get(s.id)) {
        if (isCategory) {
          db.prepare(`INSERT INTO categories (id, name, type, color, icon, created_at)
            VALUES (?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`)
            .run(s.id, s.name, s.type, s.color, s.icon, s.created_at || null);
        } else {
          db.prepare(`INSERT INTO tags (id, name, color, created_at)
            VALUES (?, ?, ?, COALESCE(?, datetime('now')))`)
            .run(s.id, s.name, s.color, s.created_at || null);
        }
      }
      for (const t of tables) moveIds(db, t, column, details.moved?.[t] || [], s.id);
      if (!isCategory) {
        for (const { table: linkTable, other } of TAG_LINK_TABLES) {
          const link = details.links?.[linkTable] || { source: [], preexisting_target: [] };
          for (const otherId of link.source) {
            db.prepare(`INSERT OR IGNORE INTO ${linkTable} (${other}, tag_id) VALUES (?, ?)`).run(otherId, s.id);
            if (!link.preexisting_target.includes(otherId)) {
              db.prepare(`DELETE FROM ${linkTable} WHERE ${other} = ? AND tag_id = ?`).run(otherId, details.target_id);
            }
          }
        }
      }
    } else if (entry.action === 'DUPLICATE_DELETE') {
      // Duplicados exatos removidos em lote: repor do snapshot (com tags).
      // linked_transaction_id só se o par ainda existir (FK).
      for (const item of details.snapshot || []) {
        if (db.prepare('SELECT id FROM transactions WHERE id = ?').get(item.id)) continue;
        const linkedId = item.linked_transaction_id
          && db.prepare('SELECT id FROM transactions WHERE id = ?').get(item.linked_transaction_id)
          ? item.linked_transaction_id : null;
        db.prepare(`INSERT INTO transactions
          (id, account_id, category_id, person_id, date, amount, description, notes, type, linked_transaction_id, external_hash, source, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`)
          .run(item.id, item.account_id, item.category_id, item.person_id, item.date, item.amount,
            item.description, item.notes, item.type, linkedId, item.external_hash,
            item.source || 'MANUAL', item.created_at || null);
        for (const tagId of item.tag_ids || []) {
          db.prepare('INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)').run(item.id, tagId);
        }
        restoreTransactionRefs(db, item.refs);
      }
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
