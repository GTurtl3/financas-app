// TRF/TRANSFERENCIA é meio de pagamento, não natureza económica: sem par
// simétrico nunca sai de entradas/despesas (excluir criou balanço -160k).
// Serve só para sinalizar movimentos por rever/ligar.
export const TRANSFER_LIKE_REGEX = /\b(TRF|TRANSFERENCIA|TRANSFERÊNCIA)\b/i;

export function isUncategorizedTransferLike(tx) {
  return tx.type !== 'TRANSFER' && !tx.category_id
    && TRANSFER_LIKE_REGEX.test(tx.description || '');
}
