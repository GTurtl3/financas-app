// --- Helper Methods ---
// Mapeamentos de colunas são objetos planos { campo: índice|boolean };
// undefined e ausência da chave significam o mesmo ("— nenhuma —").
function mappingEquals(a, b) {
  const left = a || {};
  const right = b || {};
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  // false (ex.: invertSign desligado) equivale a ausente; 0 é coluna válida.
  const normalize = (value) => (value === false || value == null ? null : value);
  for (const key of keys) {
    if (normalize(left[key]) !== normalize(right[key])) return false;
  }
  return true;
}

// --- Public API ---
// Uma pré-visualização só é válida para a conta/perfil/mapeamento com que
// foi gerada: os duplicados estimados, avisos e movimentos mostrados foram
// calculados contra essa conta e esse mapeamento. Se o utilizador mudar
// qualquer um depois, a pré-visualização está stale e importar fica
// bloqueado até reanalisar (voltar aos valores originais desbloqueia).
export function isPreviewStale(snapshot, current) {
  if (!snapshot) return false;
  return String(snapshot.accountId ?? '') !== String(current.accountId ?? '')
    || String(snapshot.profileId ?? '') !== String(current.profileId ?? '')
    || Boolean(snapshot.createDetected) !== Boolean(current.createDetected)
    || !mappingEquals(snapshot.mapping, current.mapping);
}
