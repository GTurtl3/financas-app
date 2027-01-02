// Estimativa do caminho guiado (Organizar): limiares 80/90/100% sobre os
// movimentos restantes nesta fila. Limiares que pedem o mesmo número de
// decisões colapsam numa só linha — ex.: 90% e 100% com as mesmas 166
// decisões acontece quando o último grupo concentra >10% dos movimentos
// restantes (grupos opacos vão para o fim da fila); mostrar os dois
// números lado a lado parecia um erro de contas.
export function guidedThresholdRows(guided) {
  if (!guided) return [];
  const total = guided.total_movements || 0;
  const rows = [];
  for (const pct of [80, 90, 100]) {
    const decisions = guided[`decisions_to_${pct}_pct`];
    if (!Number.isFinite(decisions)) continue;
    const coveredRaw = guided[`movements_to_${pct}_pct`];
    const covered = Number.isFinite(coveredRaw)
      ? Math.min(coveredRaw, total)
      : (pct === 100 ? total : null);
    const last = rows[rows.length - 1];
    if (last && last.decisions === decisions) {
      last.pcts.push(pct);
      if (covered !== null) {
        last.covered = covered;
        last.remaining = Math.max(total - covered, 0);
      }
    } else {
      rows.push({
        decisions,
        pcts: [pct],
        covered,
        remaining: covered === null ? null : Math.max(total - covered, 0)
      });
    }
  }
  return rows;
}
