// Seleção de duplicados por limiar de confiança (lote em Organizar).
export const DUPLICATE_THRESHOLDS = [0.8, 0.85, 0.95];

export function duplicateKey(pair) {
  return pair.transaction_ids.join(':');
}

export function selectDuplicatesByThreshold(pairs, threshold) {
  const eligible = threshold === null
    ? pairs
    : pairs.filter((pair) => pair.confidence >= threshold);
  return new Set(eligible.map(duplicateKey));
}

export function countDuplicatesByThreshold(pairs, threshold) {
  return selectDuplicatesByThreshold(pairs, threshold).size;
}
