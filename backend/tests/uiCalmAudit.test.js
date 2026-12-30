// --- Imports ---
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireInteger, requireValidDate } from '../src/utils/validation.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf-8');

// --- Tests ---
test('UI calma: navegação principal tem só quatro destinos partilhados', () => {
  const registry = read('frontend/src/modules/registry.js');
  const nav = registry.slice(registry.indexOf('nav: ['), registry.indexOf('],\n    routes:'));
  assert.equal((nav.match(/\{ to:/g) || []).length, 4);
  for (const label of ['Início', 'Movimentos', 'Organizar', 'Avançado']) {
    assert.match(nav, new RegExp(label));
  }
  assert.match(read('frontend/src/components/layout/MobileBottomNav.vue'), /navItems/);
  assert.match(read('frontend/src/router/index.js'), /pathMatch/);
});

test('UI calma: início responde ao core sem rankings', () => {
  const dashboard = read('frontend/src/views/DashboardView.vue');
  assert.match(dashboard, /O que precisa de ti/);
  assert.match(dashboard, /Saldo das contas/);
  assert.match(dashboard, /Movimentos recentes/);
  assert.match(dashboard, /Como vai o mês/);
  assert.doesNotMatch(dashboard, /TopRankingsPanel|RecentTransactionsList/);
});

test('validação: datas reais e inteiros seguros', () => {
  assert.equal(requireValidDate('2024-02-29', 'date'), '2024-02-29');
  assert.throws(() => requireValidDate('2026-02-31', 'date'), /data real/);
  assert.throws(() => requireInteger(Number.MAX_SAFE_INTEGER, 'amount'));
});

test('API: respostas sem cache e erros 500 genéricos', () => {
  const app = read('backend/src/app.js');
  assert.match(app, /Cache-Control', 'no-store'/);
  assert.match(app, /X-Request-Id/);
  assert.match(app, /status < 500 \? err\.message : 'Erro interno do servidor\.'/);
});
