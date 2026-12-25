// Aliases canónicos de entidades (PR1 correspondências).
// Um padrão normalizado pertence a no máximo uma pessoa/entidade:
// ambíguo ou genérico é rejeitado, nunca adivinhado. match_keywords
// continua a existir como legado; entity_aliases é a fonte nova.
import { isGenericAliasPattern, normalizeText } from '../utils/merchant.js';

export class AliasRejectedError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// Adiciona alias validado. Devolve a linha criada (ou existente do dono).
export function addAlias(db, personId, rawPattern, matchType = 'EXACT') {
  const pattern = normalizeText(rawPattern);
  if (isGenericAliasPattern(pattern)) {
    throw new AliasRejectedError('ALIAS_GENERIC', `Alias genérico rejeitado: ${pattern || '(vazio)'}`);
  }
  const existing = db.prepare(
    'SELECT * FROM entity_aliases WHERE normalized_pattern = ?').get(pattern);
  if (existing) {
    if (existing.person_id === personId) return existing;
    throw new AliasRejectedError('ALIAS_AMBIGUOUS',
      `Alias ambíguo rejeitado: ${pattern} já pertence a outra entidade`);
  }
  const info = db.prepare(
    'INSERT INTO entity_aliases (person_id, normalized_pattern, match_type) VALUES (?, ?, ?)')
    .run(personId, pattern, matchType);
  return db.prepare('SELECT * FROM entity_aliases WHERE id = ?').get(info.lastInsertRowid);
}

// Resolve descrição para entidade via alias EXACT/STARTS_WITH/IBAN.
// Sem correspondência única devolve null (exceção para o utilizador).
export function resolveAlias(db, description) {
  const text = normalizeText(description);
  if (!text) return null;
  const iban = String(description || '').toUpperCase().replace(/[\s-]/g, '')
    .match(/PT\d{23}/)?.[0];
  const rows = db.prepare('SELECT * FROM entity_aliases').all();
  const matches = rows.filter((row) => {
    if (row.match_type === 'IBAN') return iban && row.normalized_pattern.replace(/\s/g, '') === iban;
    if (row.match_type === 'STARTS_WITH') return text.startsWith(row.normalized_pattern);
    return text === row.normalized_pattern || text.split(' ').join(' ').includes(row.normalized_pattern);
  });
  const owners = new Set(matches.map((m) => m.person_id));
  if (owners.size !== 1) return null;
  const best = matches.sort((a, b) => b.normalized_pattern.length - a.normalized_pattern.length)[0];
  db.prepare('UPDATE entity_aliases SET hits_count = hits_count + 1 WHERE id = ?').run(best.id);
  return best;
}

// Backfill idempotente de people.match_keywords para entity_aliases.
// Genéricos/ambíguos são contados e ignorados, nunca inseridos.
export function backfillAliasesFromMatchKeywords(db) {
  const report = { created: 0, ambiguous: [], generic_rejected: 0 };
  const byPattern = new Map();
  for (const person of db.prepare(
    "SELECT id, match_keywords FROM people WHERE match_keywords IS NOT NULL AND TRIM(match_keywords) <> ''").all()) {
    for (const raw of String(person.match_keywords).split(',')) {
      const pattern = normalizeText(raw);
      if (!pattern) continue;
      if (isGenericAliasPattern(pattern)) { report.generic_rejected += 1; continue; }
      if (!byPattern.has(pattern)) byPattern.set(pattern, new Set());
      byPattern.get(pattern).add(person.id);
    }
  }
  const insert = db.prepare(
    'INSERT OR IGNORE INTO entity_aliases (person_id, normalized_pattern) VALUES (?, ?)');
  for (const [pattern, owners] of byPattern) {
    if (owners.size > 1) { report.ambiguous.push(pattern); continue; }
    report.created += insert.run([...owners][0], pattern).changes;
  }
  return report;
}
