// Main Logic
// Alinha o Chart.js com os design tokens (claro/escuro via CSS vars).
// Os tokens --color-* já são rgb(var(--rgb-*)); ler o tripleto --rgb-*
// diretamente, senão sai rgb(rgb(...) / alfa) inválido e o Chart.js cai
// no cinzento por defeito (ilegível em dark).
export function tokenColor(name, alpha = 1) {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue(`--rgb-${name}`)
    .trim();
  return raw ? `rgb(${raw} / ${alpha})` : undefined;
}

export function applyChartTheme(Chart) {
  // ink-2: contraste ~12:1 em dark e ~10:1 em claro (WCAG AA folgado)
  // para eixos/datas/legenda; muted ficava fraco sobre surface.
  Chart.defaults.color = tokenColor('ink-2');
  Chart.defaults.borderColor = tokenColor('line-strong', 0.45);
  Chart.defaults.font.family =
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  Chart.defaults.font.size = 12;
  const reduced = document.documentElement.dataset.motion === 'reduced' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  Chart.defaults.animation = reduced ? false : undefined;
  const plugins = Chart.defaults.plugins || {};
  plugins.legend = {
    ...(plugins.legend || {}),
    labels: { ...(plugins.legend?.labels || {}), color: tokenColor('ink-2') }
  };
  plugins.tooltip = {
    ...(plugins.tooltip || {}),
    backgroundColor: tokenColor('surface-2'),
    titleColor: tokenColor('ink'),
    bodyColor: tokenColor('ink-2'),
    borderColor: tokenColor('line-strong'),
    borderWidth: 1
  };
  Chart.defaults.plugins = plugins;
}

// Chama callback quando o tema muda (sistema ou data-theme manual);
// devolve função para remover os listeners.
export function onChartThemeChange(callback) {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const observer = new MutationObserver(callback);
  media.addEventListener?.('change', callback);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-accent', 'data-motion'] });
  return () => {
    media.removeEventListener?.('change', callback);
    observer.disconnect();
  };
}
