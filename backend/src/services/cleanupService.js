// Imports
import { getDatabase } from '../db/database.js';
import { createHttpError } from '../utils/validation.js';
import { restoreTransactionRefs, snapshotTransactionRefs } from '../utils/transactionRefs.js';
import { duplicateRules, exactDuplicateGroups, unusedRules } from './cleanup/report.js';

export { getCleanupReport } from './cleanup/report.js';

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

// --- Fundir contas ---
export function mergeAccounts(payload = {}) {
  const targetId = Number(payload.target_id);
  const sourceIds = [...new Set((Array.isArray(payload.source_ids)
    ? payload.source_ids : [payload.source_id]).map(Number).filter(Boolean))]
    .filter((id) => id !== targetId);
  if (!targetId || !sourceIds.length) throw createHttpError(400, 'Escolhe a conta principal e pelo menos uma duplicada.');
  const db = getDatabase();
  const target = db.prepare('SELECT * FROM accounts WHERE id = ?').get(targetId);
  if (!target) throw createHttpError(404, 'Conta principal não encontrada.');
  const sources = sourceIds.map((id) => db.prepare('SELECT * FROM accounts WHERE id = ?').get(id));
  if (sources.some((x) => !x)) throw createHttpError(404, 'Conta duplicada não encontrada.');
  if (sources.some((x) => x.currency !== target.currency)) {
    throw createHttpError(400, 'Só é possível fundir contas na mesma moeda.');
  }
  const balanceOf = (acc) => (acc.initial_balance || 0)
    + db.prepare('SELECT COALESCE(SUM(amount),0) AS s FROM transactions WHERE account_id = ?').get(acc.id).s;
  const perSource = sources.map((source) => {
    const moved = {};
    for (const table of ACCOUNT_TABLES) moved[table] = idsIn(db, table, 'account_id', source.id);
    return { source, moved };
  });
  const preview = {
    target: { id: target.id, name: target.name, currency: target.currency, balance_cents: balanceOf(target) },
    sources: perSource.map(({ source, moved }) => ({
      id: source.id, name: source.name, movements: moved.transactions.length,
      balance_cents: balanceOf(source), rules: moved.categorization_rules.length
    }))
  };
  preview.totals = preview.sources.reduce((acc, x) => ({
    movements: acc.movements + x.movements, balance_cents: acc.balance_cents + x.balance_cents
  }), { movements: 0, balance_cents: 0 });
  if (payload.preview === true) return { preview: true, ...preview };
  if (payload.expected_source_transactions !== undefined
    && Number(payload.expected_source_transactions) !== preview.totals.movements) {
    throw createHttpError(409, 'A conta mudou entretanto. Atualiza o relatório e tenta outra vez.');
  }
  const addBalance = payload.balance_mode === 'add';
  const targetStatement = {
    statement_balance: target.statement_balance ?? null,
    statement_balance_date: target.statement_balance_date ?? null,
    statement_balance_max_tx_id: target.statement_balance_max_tx_id ?? null
  };
  const hadStatement = sources.some((x) => x.statement_balance != null) || target.statement_balance != null;
  const balanceAdded = addBalance ? sources.reduce((n, x) => n + (x.initial_balance || 0), 0) : 0;
  return db.transaction(() => {
    for (const { moved } of perSource) {
      for (const table of ACCOUNT_TABLES) moveIds(db, table, 'account_id', moved[table], targetId);
    }
    if (hadStatement) {
      db.prepare(`UPDATE accounts SET statement_balance = NULL, statement_balance_date = NULL,
        statement_balance_max_tx_id = NULL WHERE id = ?`).run(targetId);
    }
    if (balanceAdded) {
      db.prepare('UPDATE accounts SET initial_balance = initial_balance + ? WHERE id = ?')
        .run(balanceAdded, targetId);
    }
    for (const source of sources) db.prepare('DELETE FROM accounts WHERE id = ?').run(source.id);
    const batchId = audit(db, 'ACCOUNT_MERGE', 'account', targetId, {
      source: sources[0], sources, target_id: targetId,
      moved: perSource[0].moved, moved_by_source: perSource.map((x) => x.moved),
      balance_added: balanceAdded, target_statement: targetStatement
    });
    return { merged: true, batch_id: batchId, ...preview, moved_transactions: preview.totals.movements };
  })();
}

// --- Fundir pessoas/entidades ---
// Multi-fonte (variantes Ana Rita/Ana R./A. Rita): escolher principal,
// preview com movimentos/dívidas/aliases/regras, merge transacional e
// undo único. preview=true não altera nada.
export function mergePeople(payload = {}) {
  const targetId = Number(payload.target_id);
  const sourceIds = [...new Set((Array.isArray(payload.source_ids)
    ? payload.source_ids : [payload.source_id]).map(Number).filter(Boolean))]
    .filter((id) => id !== targetId);
  if (!targetId || !sourceIds.length) throw createHttpError(400, 'Escolhe o perfil principal e pelo menos um duplicado.');
  const db = getDatabase();
  const target = db.prepare('SELECT * FROM people WHERE id = ?').get(targetId);
  if (!target) throw createHttpError(404, 'Perfil principal não encontrado.');
  const sources = sourceIds.map((id) => db.prepare('SELECT * FROM people WHERE id = ?').get(id));
  if (sources.some((x) => !x)) throw createHttpError(404, 'Perfil duplicado não encontrado.');
  if (sources.some((x) => x.type !== target.type)) {
    throw createHttpError(400, 'Conflito: perfis de tipos diferentes (pessoa vs entidade). Revê antes de fundir.');
  }
  const perSource = sources.map((source) => {
    const moved = {};
    for (const table of PERSON_TABLES) moved[table] = idsIn(db, table, 'person_id', source.id);
    moved.entity_aliases = idsIn(db, 'entity_aliases', 'person_id', source.id);
    return { source, moved };
  });
  const preview = {
    target: { id: target.id, name: target.name, type: target.type },
    sources: perSource.map(({ source, moved }) => ({
      id: source.id, name: source.name,
      movements: moved.transactions.length,
      debts: moved.debts.length + moved.debt_settlements.length,
      aliases: moved.entity_aliases.length,
      rules: moved.categorization_rules.length
    }))
  };
  preview.totals = preview.sources.reduce((acc, x) => ({
    movements: acc.movements + x.movements, debts: acc.debts + x.debts,
    aliases: acc.aliases + x.aliases, rules: acc.rules + x.rules
  }), { movements: 0, debts: 0, aliases: 0, rules: 0 });
  if (payload.preview === true) return { preview: true, ...preview };
  return db.transaction(() => {
    for (const { source, moved } of perSource) {
      for (const table of PERSON_TABLES) moveIds(db, table, 'person_id', moved[table], targetId);
      moveIds(db, 'entity_aliases', 'person_id', moved.entity_aliases, targetId);
    }
    const keywords = [...new Set([target.match_keywords,
      ...sources.flatMap((x) => [x.match_keywords, x.name])]
      .flatMap((v) => String(v || '').split(',').map((k) => k.trim()).filter(Boolean)))].join(', ');
    db.prepare('UPDATE people SET match_keywords = ? WHERE id = ?').run(keywords || null, targetId);
    for (const source of sources) db.prepare('DELETE FROM people WHERE id = ?').run(source.id);
    const batchId = audit(db, 'PEOPLE_MERGE', 'person', targetId, {
      source: sources[0], sources, target_id: targetId,
      target_keywords: target.match_keywords,
      moved: perSource[0].moved, moved_by_source: perSource.map((x) => x.moved)
    });
    return { merged: true, batch_id: batchId, ...preview,
      moved_transactions: preview.totals.movements };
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
  if (!entry || entry.undone_at || !['ACCOUNT_MERGE', 'PEOPLE_MERGE', 'RULE_CLEANUP', 'CATEGORY_MERGE', 'TAG_MERGE', 'DUPLICATE_DELETE', 'RULE_AUDIT_PAUSE', 'CATEGORY_RECOMMENDATION_APPLY'].includes(entry.action)) {
    throw createHttpError(400, 'Esta ação não pode ser desfeita.');
  }
  const details = JSON.parse(entry.details || '{}');
  return db.transaction(() => {
    if (entry.action === 'ACCOUNT_MERGE') {
      const sources = details.sources || [details.source];
      sources.forEach((s, i) => {
        if (!db.prepare('SELECT id FROM accounts WHERE id = ?').get(s.id)) {
          db.prepare(`INSERT INTO accounts (id, name, type, parser_type, initial_balance, currency, is_active, created_at,
              statement_balance, statement_balance_date, statement_balance_max_tx_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), ?, ?, ?)`)
            .run(s.id, s.name, s.type, s.parser_type, s.initial_balance, s.currency, s.is_active, s.created_at || null,
              s.statement_balance ?? null, s.statement_balance_date ?? null, s.statement_balance_max_tx_id ?? null);
        }
        const moved = details.moved_by_source?.[i] || details.moved || {};
        for (const table of ACCOUNT_TABLES) moveIds(db, table, 'account_id', moved[table] || [], s.id);
      });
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
      const sources = details.sources || [details.source];
      sources.forEach((s, i) => {
        if (!db.prepare('SELECT id FROM people WHERE id = ?').get(s.id)) {
          db.prepare(`INSERT INTO people (id, name, type, match_keywords, notes, created_at)
            VALUES (?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`)
            .run(s.id, s.name, s.type, s.match_keywords, s.notes, s.created_at || null);
        }
        const moved = details.moved_by_source?.[i] || details.moved || {};
        for (const table of PERSON_TABLES) moveIds(db, table, 'person_id', moved[table] || [], s.id);
        moveIds(db, 'entity_aliases', 'person_id', moved.entity_aliases || [], s.id);
      });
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
    } else if (entry.action === 'CATEGORY_RECOMMENDATION_APPLY') {
      const categoryId = details.category?.id;
      for (const tx of details.snapshot || []) {
        db.prepare(`UPDATE transactions SET category_id = ?, classification_source = ?,
          confidence = ?, review_status = ?, classification_reason = ?, updated_at = datetime('now')
          WHERE id = ? AND category_id = ?`)
          .run(tx.category_id, tx.classification_source, tx.confidence, tx.review_status,
            tx.classification_reason, tx.id, categoryId);
      }
      if (details.created_category && categoryId) {
        const refs = ['transactions', 'categorization_rules', 'recurring_payments', 'bills', 'budgets']
          .reduce((n, table) => n + db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE category_id = ?`).get(categoryId).n, 0)
          + db.prepare('SELECT COUNT(*) AS n FROM people WHERE default_category_id = ?').get(categoryId).n;
        if (refs > 0) throw createHttpError(409, 'A categoria criada já tem outras ligações. Remove-as antes de desfazer.');
        db.prepare('DELETE FROM categories WHERE id = ?').run(categoryId);
      }
    } else if (entry.action === 'RULE_AUDIT_PAUSE') {
      for (const rule of details.snapshot || []) {
        db.prepare('UPDATE categorization_rules SET auto_apply_enabled = ? WHERE id = ?')
          .run(rule.auto_apply_enabled ?? 1, rule.id);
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
