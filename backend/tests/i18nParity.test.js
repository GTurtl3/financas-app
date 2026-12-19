// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const frontendSrc = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)), '../../frontend/src'
);

async function loadDict(name) {
  const mod = await import(pathToFileURL(path.join(frontendSrc, 'i18n', name)).href);
  return mod.default;
}

test('i18n: chaves PT-PT = EN, sem traduções vazias nem placeholders divergentes', async () => {
  const pt = await loadDict('pt.js');
  const en = await loadDict('en.js');
  assert.deepEqual(Object.keys(en).sort(), Object.keys(pt).sort());
  for (const [key, value] of Object.entries(en)) {
    assert.equal(typeof value, 'string', key);
    assert.ok(value.trim().length > 0, `tradução vazia: ${key}`);
    const placeholders = (s) => [...s.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort();
    assert.deepEqual(placeholders(value), placeholders(key), `placeholders: ${key}`);
    assert.equal(pt[key], key, `pt.js deve ser identidade: ${key}`);
  }
});

test('i18n: todas as chaves t("...") usadas na UI existem nos dicionários', async () => {
  const pt = await loadDict('pt.js');
  const missing = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (entry.name !== 'i18n') walk(full); continue; }
      if (!/\.(vue|js)$/.test(entry.name)) continue;
      const src = fs.readFileSync(full, 'utf8');
      for (const match of src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'(?=[,)])|\bt\("((?:[^"\\]|\\.)*)"(?=[,)])/g)) {
        const key = (match[1] ?? JSON.parse(`"${match[2]}"`)).replace(/\\'/g, "'");
        if (!(key in pt)) missing.push(`${path.relative(frontendSrc, full)}: ${key}`);
      }
    }
  };
  walk(frontendSrc);
  assert.deepEqual(missing, []);
});
