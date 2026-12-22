// Sequenciamento de pedidos: respostas fora de ordem nunca sobrescrevem
// estado mais recente. Cada load pede um token; só o último token escreve.
export function createRequestSequencer() {
  let current = 0;
  return {
    next() {
      current += 1;
      return current;
    },
    isCurrent(token) {
      return token === current;
    },
    invalidate() {
      current += 1;
    }
  };
}
