// PR6B: Planeamento + Pessoas/Dívidas em Ui* do design system e
// testes frontend Vitest (componentes Ui*, seleção em lote,
// formatação/rótulos de métricas) ligados no CI via packaging/.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const listVue = (dir) => fs.readdirSync(new URL('../../' + dir, import.meta.url))
  .filter((name) => name.endsWith('.vue')).map((name) => `${dir}/${name}`);

// Âmbito PR6B (antes: table 3, button 78, input 29, select 17, Ui* 0).
const SCOPE = [
  'frontend/src/views/PlanningView.vue',
  'frontend/src/views/PeopleDebtsView.vue',
  ...listVue('frontend/src/components/planning'),
  ...listVue('frontend/src/components/people')
];

test('PR6B: zero table/button/input/select crus no âmbito migrado', () => {
  const counts = { table: 0, button: 0, input: 0, select: 0, ui: 0 };
  for (const file of SCOPE) {
    const src = read(file);
    counts.table += (src.match(/<table[\s>]/g) || []).length;
    counts.button += (src.match(/<button[\s>]/g) || []).length;
    counts.input += (src.match(/<input[\s>]/g) || []).length;
    counts.select += (src.match(/<select[\s>]/g) || []).length;
    counts.ui += (src.match(/<Ui[A-Z]/g) || []).length;
  }
  assert.deepEqual(
    { table: counts.table, button: counts.button, input: counts.input, select: counts.select },
    { table: 0, button: 0, input: 0, select: 0 }
  );
  assert.ok(counts.ui > 150, `uso Ui* drástico (${counts.ui})`);
});

test('PR6B: subcomponentes de Planeamento/Pessoas abaixo de 300 linhas', () => {
  for (const file of SCOPE.filter((f) => f.includes('/components/'))) {
    const lines = read(file).split('\n').length;
    assert.ok(lines < 300, `${file}: ${lines} linhas`);
  }
  // Extraídos neste PR para cumprir o limite sem mudar comportamento.
  for (const file of [
    'frontend/src/components/planning/PlanningRecurringPanel.vue',
    'frontend/src/components/planning/PlanningBillsPanel.vue',
    'frontend/src/components/people/PersonSummaryCards.vue',
    'frontend/src/components/people/PersonTransactionsPanel.vue',
    'frontend/src/components/people/PersonDebtsHistory.vue'
  ]) {
    assert.ok(fs.existsSync(new URL('../../' + file, import.meta.url)), file);
  }
});

test('PR6B: modais/tabelas/segmentados/métricas/lote em Ui*', () => {
  for (const modal of ['AvulsaDebtModal', 'DiscoverProfilesModal',
    'LinkProfileTransactionsModal', 'PersonFormModal', 'SettlementFormModal']) {
    const src = read(`frontend/src/components/people/${modal}.vue`);
    assert.match(src, /<UiModal/, modal);
    assert.doesNotMatch(src, /useModalFocus/, modal);
  }
  for (const table of ['DiscoverProfilesModal', 'LinkProfileTransactionsModal',
    'PersonTransactionsPanel']) {
    const src = read(`frontend/src/components/people/${table}.vue`);
    assert.match(src, /<UiDataTable/, table);
    assert.match(src, /#head-/, `${table} cabeçalhos ordenáveis`);
    assert.match(src, /caption/, `${table} caption acessível`);
  }
  assert.match(read('frontend/src/views/PeopleDebtsView.vue'), /<UiSegmentedControl/);
  assert.match(read('frontend/src/components/planning/PlanningForecastPanel.vue'),
    /<UiSegmentedControl/);
  assert.match(read('frontend/src/components/planning/PlanningForecastPanel.vue'),
    /<UiMetricCard/);
  assert.match(read('frontend/src/components/people/PersonSummaryCards.vue'),
    /<UiMetricCard/);
  // Seleção em lote uniforme nas sugestões e na associação de movimentos.
  for (const file of ['SuggestedMatchesCard', 'LinkProfileTransactionsModal']) {
    assert.match(read(`frontend/src/components/people/${file}.vue`),
      /useBatchSelection/, file);
  }
});

test('PR6B: Vitest frontend pinado, sem addons nativos novos', () => {
  const pkg = JSON.parse(read('frontend/package.json'));
  assert.equal(pkg.scripts.test, 'vitest run');
  for (const dep of ['vitest', '@vue/test-utils', 'jsdom']) {
    assert.match(pkg.devDependencies[dep], /^\d+\.\d+\.\d+$/,
      `${dep} pinado exato: ${pkg.devDependencies[dep]}`);
    assert.equal(pkg.dependencies[dep], undefined, `${dep} só dev`);
  }
  const lock = JSON.parse(read('frontend/package-lock.json'));
  for (const dep of ['vitest', '@vue/test-utils', 'jsdom']) {
    const entry = lock.packages[`node_modules/${dep}`];
    assert.ok(entry, `lockfile tem ${dep}`);
    assert.equal(entry.version, pkg.devDependencies[dep], `lockfile ${dep}`);
    assert.equal(entry.hasInstallScript, undefined, `${dep} sem install script`);
  }
  const config = read('frontend/vitest.config.js');
  assert.match(config, /environment: 'jsdom'/);
  for (const spec of ['ui-components', 'batch-selection', 'formatters-metrics']) {
    assert.ok(fs.existsSync(
      new URL(`../../frontend/tests/${spec}.spec.js`, import.meta.url)), spec);
  }
  const root = JSON.parse(read('package.json'));
  assert.equal(root.scripts['test:frontend'], 'npm test --prefix frontend');
});

test('PR6B: CI com testes frontend via packaging/ (passo do David)', () => {
  const ci = read('packaging/ci/ci.yml');
  assert.match(ci, /Instalar frontend, testar \(Vitest\) e compilar/);
  assert.match(ci, /working-directory: frontend\n\s+run: \|\n\s+npm ci\n\s+npm test\n\s+npm run build/);
});

test('PR6B i18n: chave nova PT-PT/EN presente nos dois', async () => {
  const pt = (await import('../../frontend/src/i18n/pt.js')).default;
  const en = (await import('../../frontend/src/i18n/en.js')).default;
  assert.equal(pt['Desde sempre'], 'Desde sempre');
  assert.equal(en['Desde sempre'], 'All time');
});
