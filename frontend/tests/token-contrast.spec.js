// Contraste WCAG 2.2 AA dos design tokens (style.css), calculado a partir
// dos tripletos --rgb-*: texto normal >= 4.5:1, UI/ícones/anel de foco
// >= 3:1. Cobre tema claro/escuro x 5 cores principais (verde/azul/roxo/
// laranja/rosa) nos pares que a UI realmente usa (texto sobre superfícies,
// badges/alerts, botões sólidos, selecionados, desativado, sidebar,
// placeholder, foco, bordas de input, progresso e séries de gráfico).
// Nota: é uma auditoria computada dos tokens, não um browser real — a
// regra color-contrast do axe continua desativada em jsdom (ver
// axe-main-pages.spec.js) e a verificação em browser real fica pendente.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync('src/style.css', 'utf8');

function blockTokens(re) {
  const m = css.match(re);
  if (!m) return {};
  const out = {};
  for (const [, name, val] of m[1].matchAll(/--rgb-([a-z0-9-]+):\s*(\d+ \d+ \d+)\s*;/g)) {
    out[name] = val.split(' ').map(Number);
  }
  return out;
}

const light = blockTokens(/:root \{\n  color-scheme: light;([\s\S]*?)\n\}/);
const darkMedia = blockTokens(
  /@media \(prefers-color-scheme: dark\) \{\n  :root:not\(\[data-theme="light"\]\) \{([\s\S]*?)\n  \}\n\}/
);
const darkAttr = blockTokens(/:root\[data-theme="dark"\] \{([\s\S]*?)\n\}/);

const accents = { verde: { light: {}, dark: {} } };
for (const name of ['azul', 'roxo', 'laranja', 'rosa']) {
  accents[name] = {
    light: blockTokens(new RegExp(`:root\\[data-accent="${name}"\\] \\{([^}]*)\\}`)),
    dark: blockTokens(new RegExp(`:root\\[data-theme="dark"\\]\\[data-accent="${name}"\\] \\{([^}]*)\\}`))
  };
}

function luminance([r, g, b]) {
  const f = (c) => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function ratio(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
const blend = (fg, bg, alpha) => fg.map((c, i) => Math.round(c * alpha + bg[i] * (1 - alpha)));

// [frente, fundo, mínimo] — frente pode ser 'token@alfa' (composto sobre o fundo)
const PAIRS = [];
for (const fg of ['ink', 'ink-2', 'muted', 'faint']) {
  for (const bg of ['app', 'surface', 'surface-2', 'surface-3']) PAIRS.push([fg, bg, 4.5]);
}
for (const [fg, soft] of [
  ['positive', 'positive-soft'], ['positive-strong', 'positive-soft'],
  ['negative', 'negative-soft'], ['warning', 'warning-soft'],
  ['warning-ink', 'warning-soft'], ['info', 'info-soft'],
  ['info-ink', 'info-soft'], ['accent', 'accent-soft'], ['primary', 'primary-soft']
]) {
  PAIRS.push([fg, soft, 4.5], [fg, 'surface', 4.5], [fg, 'app', 4.5]);
}
PAIRS.push(
  ['primary-ink', 'primary', 4.5], // botão primário / nav selecionada / chip selecionado
  ['primary-ink', 'primary-hover', 4.5],
  ['accent-ink', 'accent', 4.5],
  ['accent-ink', 'accent-hover', 4.5],
  ['inkbtn-ink', 'inkbtn', 4.5], // botão dark / chip de tag selecionado
  ['inkbtn-ink', 'inkbtn-hover', 4.5],
  ['warning-solid-ink', 'warning-solid', 4.5],
  ['info-solid-ink', 'info', 4.5], // botão info sólido (barra de lote)
  ['sidebar-ink', 'sidebar', 4.5],
  ['sidebar-ink', 'sidebar-hover', 4.5],
  ['sidebar-muted', 'sidebar', 4.5],
  ['sidebar-muted', 'sidebar-hover', 4.5],
  ['sidebar-ink@0.8', 'sidebar', 4.5], // nav inativa (text-sidebar-ink/80)
  ['sidebar-ink@0.8', 'sidebar-hover', 4.5],
  ['disabled-ink', 'disabled-bg', 4.5], // estado desativado (forçado em CSS global)
  ['ink-2', 'surface-3', 4.5], // segmentado não selecionado sobre a calha
  ['ink', 'surface-2', 4.5], // preset selecionado (Sistema)
  ['primary-bright', 'inkbtn', 3], // ícones decorativos sobre botões dark
  ['primary', 'surface-3', 3], // preenchimento da barra de progresso vs calha
  ['positive', 'surface', 3], // séries de gráfico
  ['negative', 'surface', 3],
  ['accent', 'surface', 3],
  ['focus', 'app', 3],
  ['focus', 'surface', 3],
  ['focus', 'surface-2', 3],
  ['sidebar-ink', 'sidebar', 3], // anel de foco na sidebar (regra própria)
  ['line-strong', 'app', 3], // borda de input
  ['line-strong', 'surface', 3],
  ['line-strong', 'surface-2', 3],
  ['disabled-line', 'surface', 3],
  ['primary', 'surface', 3] // checkbox/radio (accent-color)
);

describe('contraste dos design tokens (WCAG AA, computado)', () => {
  it('blocos dark (media e data-theme) são idênticos', () => {
    expect(Object.keys(darkMedia).length).toBeGreaterThan(30);
    expect(darkMedia).toEqual(darkAttr);
  });

  it('anel de foco na sidebar usa sidebar-ink', () => {
    expect(css).toContain('aside.bg-sidebar :focus-visible');
  });

  for (const theme of ['light', 'dark']) {
    for (const [accentName, acc] of Object.entries(accents)) {
      it(`${theme}/${accentName}: todos os pares cumprem o mínimo`, () => {
        const t = { ...(theme === 'light' ? light : darkAttr), ...acc[theme] };
        const fails = [];
        for (const [fgSpec, bg, min] of PAIRS) {
          const [fgName, alpha] = fgSpec.split('@');
          if (!t[fgName] || !t[bg]) {
            fails.push(`token em falta: ${fgName}/${bg}`);
            continue;
          }
          const fg = alpha ? blend(t[fgName], t[bg], Number(alpha)) : t[fgName];
          const r = ratio(fg, t[bg]);
          if (r < min) fails.push(`${fgSpec} sobre ${bg}: ${r.toFixed(2)} < ${min}`);
        }
        // btn-danger: texto branco sobre negative-solid
        const rNeg = ratio([255, 255, 255], t['negative-solid']);
        if (rNeg < 4.5) fails.push(`branco sobre negative-solid: ${rNeg.toFixed(2)} < 4.5`);
        expect(fails).toEqual([]);
      });
    }
  }
});
