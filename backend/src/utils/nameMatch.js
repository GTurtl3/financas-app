// Imports
import { normalizeText } from './merchant.js';

// --- Semelhança de nomes (pessoas/entidades/categorias/tags/contas) ---
// Acentos/caixa ignorados; subset de tokens, acrónimos e fuzzy (Levenshtein).
// score >= 0.92 provável; 0.78–0.92 só com confirmação do utilizador.

const STOPWORDS = new Set(['DE', 'DO', 'DA', 'DOS', 'DAS', 'E', 'LDA', 'SA', 'UNIPESSOAL', 'SGPS', 'THE']);

export function nameTokens(name) {
  return normalizeText(name).split(' ').filter((w) => w.length >= 2 && !STOPWORDS.has(w));
}

function acronym(tokens) {
  return tokens.map((w) => w[0]).join('');
}

function levenshtein(a, b) {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j += 1) rows[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      rows[i][j] = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return rows[a.length][b.length];
}

function stringRatio(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
}

// Melhor alinhamento token a token (cada token usado uma vez).
function tokenScore(tokensA, tokensB) {
  const [shorter, longer] = tokensA.length <= tokensB.length ? [tokensA, tokensB] : [tokensB, tokensA];
  const used = new Set();
  let total = 0;
  for (const token of shorter) {
    let best = 0; let bestIndex = -1;
    longer.forEach((candidate, index) => {
      if (used.has(index)) return;
      const ratio = candidate === token ? 1
        : (candidate.startsWith(token) || token.startsWith(candidate)) && Math.min(token.length, candidate.length) >= 3
          ? 0.9
          : stringRatio(token, candidate);
      if (ratio > best) { best = ratio; bestIndex = index; }
    });
    if (bestIndex >= 0) used.add(bestIndex);
    total += best;
  }
  return total / Math.max(tokensA.length, tokensB.length);
}

export function nameSimilarity(a, b) {
  const tokensA = nameTokens(a);
  const tokensB = nameTokens(b);
  if (!tokensA.length || !tokensB.length) return { score: 0, kind: 'NONE' };
  const joinedA = tokensA.join(' ');
  const joinedB = tokensB.join(' ');
  if (joinedA === joinedB) return { score: 1, kind: 'EXACT' };
  // Acrónimo: "TMP" vs "Transportes Metropolitanos Porto", "EDP" vs nome longo.
  const single = tokensA.length === 1 ? tokensA[0] : tokensB.length === 1 ? tokensB[0] : null;
  const other = tokensA.length === 1 ? tokensB : tokensB.length === 1 ? tokensA : null;
  if (single && other && other.length >= 2 && single.length >= 2 && single === acronym(other)) {
    return { score: 0.9, kind: 'ACRONYM' };
  }
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  const subset = [...setA].every((w) => setB.has(w)) || [...setB].every((w) => setA.has(w));
  if (subset) {
    const ratio = Math.min(tokensA.length, tokensB.length) / Math.max(tokensA.length, tokensB.length);
    return { score: Math.round((0.78 + ratio * 0.14) * 100) / 100, kind: 'SUBSET' };
  }
  const score = Math.max(tokenScore(tokensA, tokensB), stringRatio(joinedA, joinedB));
  return { score: Math.round(score * 100) / 100, kind: score >= 0.78 ? 'FUZZY' : 'NONE' };
}

// Pares prováveis sem combinatória: cada item entra no máximo num par,
// conflitos assinalados para bloquear a fusão automática/manual sem revisão.
export function similarPairs(items, { minScore = 0.85, nameOf = (item) => item.name, conflictOf = () => false } = {}) {
  const candidates = [];
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      const { score, kind } = nameSimilarity(nameOf(items[i]), nameOf(items[j]));
      if (score >= minScore) {
        candidates.push({ a: items[i], b: items[j], score, kind, conflict: conflictOf(items[i], items[j]) });
      }
    }
  }
  candidates.sort((x, y) => y.score - x.score);
  const used = new Set();
  const pairs = [];
  for (const candidate of candidates) {
    if (used.has(candidate.a.id) || used.has(candidate.b.id)) continue;
    used.add(candidate.a.id); used.add(candidate.b.id);
    pairs.push(candidate);
  }
  return pairs;
}
