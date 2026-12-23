// TRF/TRANSFERENCIA sem categoria = fluxo bruto entre contas (a outra conta
// pode nem estar importada). Fora de entradas/despesas; categorizar volta
// a contar. Mesma regra em JS (stats) e SQL (relatórios).
export const TRANSFER_LIKE_REGEX = /\b(TRF|TRANSFERENCIA|TRANSFERÊNCIA)\b/i;

export function isUncategorizedTransferLike(tx) {
  return tx.type !== 'TRANSFER' && !tx.category_id
    && TRANSFER_LIKE_REGEX.test(tx.description || '');
}

// Fragmento SQL: verdadeiro quando o movimento deve ficar fora dos totais.
export function uncategorizedTransferLikeSql(alias = 't') {
  const desc = `UPPER(COALESCE(${alias}.description, ''))`;
  const like = (word) => `(${desc} = '${word}' OR ${desc} LIKE '${word} %' OR ${desc} LIKE '% ${word} %' OR ${desc} LIKE '% ${word}')`;
  return `(${alias}.type != 'TRANSFER' AND ${alias}.category_id IS NULL AND (${like('TRF')} OR ${like('TRANSFERENCIA')} OR ${like('TRANSFERÊNCIA')}))`;
}
