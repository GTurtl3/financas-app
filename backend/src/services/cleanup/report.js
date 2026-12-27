// Relatório de limpeza só-leitura: deteção de contas sobrepostas,
// regras/pessoas/categorias/tags duplicadas e duplicados exatos
// (ADR 006). Extraído de cleanupService.js sem mudança de
// comportamento; as ações de limpeza importam os detetores daqui.
import { getDatabase } from '../../db/database.js';
import { normalizeText } from '../../utils/merchant.js';
import { similarPairs } from '../../utils/nameMatch.js';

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

export function duplicateRules(db) {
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
export function unusedRules(db) {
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

export function exactDuplicateGroups(db) {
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
