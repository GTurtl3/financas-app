// Regressão: Tailwind v4 preflight retirou cursor:pointer dos botões.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../../frontend/src/style.css', import.meta.url), 'utf8');

describe('cursor pointer global', () => {
  it('elementos clicáveis têm mão; desativados not-allowed', () => {
    for (const sel of ['button:not(:disabled)', 'a[href]', 'select:not(:disabled)',
      "[role='button']:not([aria-disabled='true'])", 'summary', 'label[for]']) {
      assert.ok(css.includes(sel), sel);
    }
    assert.match(css, /cursor:\s*pointer/);
    assert.match(css, /button:disabled[\s\S]*?cursor:\s*not-allowed/);
    assert.ok(css.includes("[role='button'][aria-disabled='true']"));
  });
});
