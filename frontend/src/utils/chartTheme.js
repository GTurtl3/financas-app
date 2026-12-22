// Main Logic
// Alinha o Chart.js com os design tokens (claro/escuro via CSS vars).
export function tokenColor(name, alpha = 1) {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue(`--color-${name}`)
    .trim();
  return raw ? `rgb(${raw} / ${alpha})` : undefined;
}

export function applyChartTheme(Chart) {
  Chart.defaults.color = tokenColor('muted');
  Chart.defaults.borderColor = tokenColor('line');
  Chart.defaults.font.family =
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
}

// Chama callback quando o tema muda (sistema ou data-theme manual);
// devolve função para remover os listeners.
export function onChartThemeChange(callback) {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const observer = new MutationObserver(callback);
  media.addEventListener?.('change', callback);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => {
    media.removeEventListener?.('change', callback);
    observer.disconnect();
  };
}
