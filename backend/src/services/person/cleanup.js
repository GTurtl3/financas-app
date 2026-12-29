// Limpeza reversível de perfis lixo (canais/genéricos/códigos/variantes).
// Preview primeiro; aplicar só ids confirmados e ainda lixo no servidor;
// movimentos/categorias nunca são apagados (só desliga person_id);
// dívidas/acertos bloqueiam a remoção desse perfil. Undo por snapshot.
import { getDatabase } from '../../db/database.js';
import { createHttpError } from '../../utils/validation.js';
import { merchantKey, isChannelKey, isGenericKeyword, normalizeText } from '../../utils/merchant.js';

const LINK_TABLES = ['transactions', 'categorization_rules', 'recurring_payments', 'bills'];

function isNameVariant(a, b) {
  const ta = normalizeText(a).toLowerCase().split(' ').filter(Boolean);
  const tb = normalizeText(b).toLowerCase().split(' ').filter(Boolean);
  if (!ta.length || !tb.length || ta[0] !== tb[0]) return false;
  const shared = Math.min(ta.length, tb.length);
  return ta.slice(0, shared).every((word, i) => word === tb[i]
    || (i === shared - 1 && ((word.length === 1 && tb[i].startsWith(word))
      || (tb[i].length === 1 && word.startsWith(tb[i])))));
}

function junkReason(person, all) {
  const key = merchantKey(person.name);
  if (isChannelKey(person.name) || isChannelKey(key)) return 'canal de pagamento, não é entidade';
  if (!key || isGenericKeyword(person.name) || isGenericKeyword(key)) return 'rótulo genérico/código, sem entidade';
  if (/^\d+$/.test(normalizeText(person.name))) return 'só código numérico';
  // Abreviaturas bancárias existentes (Dep/Lev/Cpr + código): lixo mesmo
  // com 0 movimentos; preview continua a exigir confirmação e undo existe.
  if (/^(DEP|LEV|CPR|TRF|PAG|DD|COB|REC|MBW|TPA)(\s+\d.*)?$/.test(normalizeText(person.name))) {
    return 'abreviatura/código bancário, sem entidade';
  }
  if (/^[A-Z]{2,4}\s+\d{3,}(\s+\d+)*$/.test(normalizeText(person.name))) {
    return 'código de entidade/operação, sem nome';
  }
  const compact = normalizeText(person.name).replace(/ /g, '');
  if (compact.length >= 8 && /\d/.test(compact)
    && (compact.replace(/\d/g, '').length <= 3
      || (compact.match(/\d/g) || []).length / compact.length >= 0.5)) {
    return 'código longo, sem nome de entidade';
  }
  const twin = all.find((other) => other.id !== person.id && other.type === person.type
    && Math.min(other.name.split(' ').length, person.name.split(' ').length) >= 2
    && isNameVariant(other.name, person.name)
    && (other.name.length > person.name.length
      || (other.name.length === person.name.length && other.id < person.id)));
  if (twin) return `variante/truncado de "${twin.name}"`;
  return null;
}

export function previewProfileCleanup() {
  const db = getDatabase();
  const people = db.prepare('SELECT * FROM people ORDER BY name').all();
  const candidates = [];
  for (const person of people) {
    const reason = junkReason(person, people);
    if (!reason) continue;
    const debts = db.prepare('SELECT COUNT(*) AS n FROM debts WHERE person_id = ?').get(person.id).n;
    const settlements = db.prepare('SELECT COUNT(*) AS n FROM debt_settlements WHERE person_id = ?').get(person.id).n;
    const linked = {};
    for (const table of LINK_TABLES) {
      linked[table] = db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE person_id = ?`).get(person.id).n;
    }
    candidates.push({
      id: person.id, name: person.name, type: person.type, reason,
      linked_transactions: linked.transactions,
      linked_rules: linked.categorization_rules,
      blocked: debts > 0 || settlements > 0,
      blocked_reason: debts > 0 || settlements > 0
        ? `tem ${debts} dívida(s) e ${settlements} acerto(s) — rever à mão` : null
    });
  }
  return { total_profiles: people.length, candidates };
}

export function applyProfileCleanup(payload = {}) {
  const ids = Array.isArray(payload.ids) ? [...new Set(payload.ids.map(Number).filter(Number.isInteger))] : [];
  if (!ids.length || ids.length > 10000) {
    throw createHttpError(400, 'Indica os perfis a limpar (ids do preview).');
  }
  const allowed = new Map(previewProfileCleanup().candidates
    .filter((c) => !c.blocked).map((c) => [c.id, c]));
  const db = getDatabase();
  return db.transaction(() => {
    const removed = [];
    for (const id of ids) {
      if (!allowed.has(id)) continue; // servidor recalcula: só lixo confirmado
      const person = db.prepare('SELECT * FROM people WHERE id = ?').get(id);
      if (!person) continue;
      const links = {};
      for (const table of LINK_TABLES) {
        links[table] = db.prepare(`SELECT id FROM ${table} WHERE person_id = ?`).all(id).map((r) => r.id);
        db.prepare(`UPDATE ${table} SET person_id = NULL WHERE person_id = ?`).run(id);
      }
      db.prepare('DELETE FROM people WHERE id = ?').run(id);
      removed.push({ person, links });
    }
    let batchId = null;
    if (removed.length) {
      const audit = db.prepare(
        "INSERT INTO audit_log (action, entity, details) VALUES ('PEOPLE_CLEANUP', 'person', ?)"
      ).run(JSON.stringify({ removed }));
      batchId = Number(audit.lastInsertRowid);
    }
    return { removed_count: removed.length, skipped_count: ids.length - removed.length, batch_id: batchId };
  })();
}

export function undoProfileCleanup(batchId) {
  const db = getDatabase();
  const entry = db.prepare('SELECT * FROM audit_log WHERE id = ?').get(Number(batchId));
  if (!entry || entry.action !== 'PEOPLE_CLEANUP' || entry.undone_at) {
    throw createHttpError(400, 'Esta limpeza não pode ser desfeita.');
  }
  const { removed = [] } = JSON.parse(entry.details || '{}');
  return db.transaction(() => {
    let restored = 0;
    for (const { person, links } of removed) {
      if (!db.prepare('SELECT id FROM people WHERE id = ?').get(person.id)) {
        db.prepare(`INSERT INTO people (id, name, type, match_keywords, notes, created_at)
          VALUES (?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`)
          .run(person.id, person.name, person.type, person.match_keywords, person.notes, person.created_at || null);
        restored += 1;
      }
      for (const table of LINK_TABLES) {
        const stmt = db.prepare(`UPDATE ${table} SET person_id = ? WHERE id = ? AND person_id IS NULL`);
        for (const rowId of links[table] || []) stmt.run(person.id, rowId);
      }
    }
    db.prepare("UPDATE audit_log SET undone_at = datetime('now') WHERE id = ?").run(entry.id);
    return { restored_count: restored, batch_id: entry.id };
  })();
}
