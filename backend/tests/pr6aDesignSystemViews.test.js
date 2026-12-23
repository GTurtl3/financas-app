// PR6A: Movimentos + Análise + Início em Ui* do design system,
// onboarding leve de 3 passos e WCAG AA (teclado/foco) nos Ui*.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const listVue = (dir) => fs.readdirSync(new URL('../../' + dir, import.meta.url))
  .filter((name) => name.endsWith('.vue')).map((name) => `${dir}/${name}`);

// Âmbito PR6A (antes: table 7, button 66, input 28, select 24, Ui* 13).
const SCOPE = [
  'frontend/src/views/TransactionsView.vue',
  'frontend/src/views/StatsView.vue',
  'frontend/src/views/DashboardView.vue',
  ...listVue('frontend/src/components/transactions'),
  ...listVue('frontend/src/components/stats'),
  ...listVue('frontend/src/components/dashboard')
];

test('PR6A: zero table/button/input/select crus no âmbito migrado', () => {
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

test('PR6A: subcomponentes de Movimentos/Análise/Início abaixo de 300 linhas', () => {
  for (const file of SCOPE.filter((f) => f.includes('/components/'))) {
    const lines = read(file).split('\n').length;
    assert.ok(lines < 300, `${file}: ${lines} linhas`);
  }
});

test('PR6A: biblioteca Ui* completa e exportada', () => {
  const index = read('frontend/src/components/ui/index.js');
  for (const name of ['UiButton', 'UiInput', 'UiSelect', 'UiCheckbox', 'UiModal',
    'UiCard', 'UiBadge', 'UiMetricCard', 'UiDataTable', 'UiSegmentedControl',
    'UiAlert', 'UiEmptyState', 'UiLoadingState', 'UiErrorState',
    'UiBatchToolbar', 'UiBatchList']) {
    assert.ok(fs.existsSync(new URL(`../../frontend/src/components/ui/${name}.vue`, import.meta.url)), name);
    assert.ok(index.includes(name), `export ${name}`);
  }
});

test('PR6A WCAG: teclado/foco nos Ui* (segmentado, modal, campos, tabela)', () => {
  const segmented = read('frontend/src/components/ui/UiSegmentedControl.vue');
  assert.match(segmented, /role="radiogroup"/);
  assert.match(segmented, /role="radio"/);
  assert.match(segmented, /aria-checked/);
  assert.match(segmented, /ArrowRight/);
  assert.match(segmented, /Home/);
  assert.match(segmented, /tabindex/);

  const modal = read('frontend/src/components/ui/UiModal.vue');
  assert.match(modal, /useModalFocus/);
  assert.match(modal, /aria-modal="true"/);
  assert.match(modal, /:aria-label="t\('Fechar'\)"/);
  assert.match(modal, /if \(!props\.busy\) emit\('close'\)/);

  for (const field of ['UiInput', 'UiSelect']) {
    const src = read(`frontend/src/components/ui/${field}.vue`);
    assert.match(src, /aria-describedby/, field);
    assert.match(src, /aria-invalid/, field);
    assert.match(src, /defineExpose\(\{ focus:/, field);
  }
  // UiSelect preserva o tipo numérico da opção (paginação/filtros).
  assert.match(read('frontend/src/components/ui/UiSelect.vue'), /_value/);
  assert.match(read('frontend/src/components/ui/UiCheckbox.vue'), /indeterminate/);
  assert.match(read('frontend/src/components/ui/UiButton.vue'), /aria-busy/);

  const table = read('frontend/src/components/ui/UiDataTable.vue');
  assert.match(table, /<caption/);
  assert.match(table, /scope="col"/);
  assert.match(table, /head-\$\{column\.key\}/);
  assert.match(table, /row-click/);
});

test('PR6A: modais de Movimentos em UiModal com guarda busy', () => {
  for (const modal of ['TransactionFormModal', 'InternalTransferModal',
    'SplitTransactionModal', 'LinkTransactionsModal', 'UncategorizedGroupsModal']) {
    const src = read(`frontend/src/components/transactions/${modal}.vue`);
    assert.match(src, /<UiModal/, modal);
    assert.doesNotMatch(src, /useModalFocus/, modal);
  }
  // Regressão: modal de transferências internas nunca abria (sem `open`).
  assert.match(read('frontend/src/components/transactions/InternalTransfersModal.vue'),
    /<UiModal open/);
});

test('PR6A onboarding: 3 passos no Início vazio, ignorável e sem bloquear', () => {
  const dashboard = read('frontend/src/views/DashboardView.vue');
  assert.match(dashboard, /OnboardingSteps v-if="isEmpty && !onboardingDismissed"/);
  assert.match(dashboard, /financas-onboarding-dismissed/);
  assert.match(dashboard, /UiEmptyState/);

  const steps = read('frontend/src/components/dashboard/OnboardingSteps.vue');
  assert.match(steps, /to: '\/importar'/);
  assert.match(steps, /to: '\/organizar'/);
  assert.match(steps, /to: '\/movimentos\?uncategorized=true'/);
  assert.match(steps, /Passo \{0\} de \{1\}/);
  assert.match(steps, /Ignorar por agora/);
  assert.equal((steps.match(/title: t\(/g) || []).length, 3, 'exatamente 3 passos');
});

test('PR6A onboarding: BD vazia devolve dashboard vazio (isEmpty)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-pr6a-'));
  process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
  const { initDatabase } = await import('../src/db/database.js');
  initDatabase();
  const { getDashboardSummary } = await import('../src/services/statsService.js');
  const summary = getDashboardSummary({});
  assert.equal(summary.recent_transactions.length, 0);
  assert.equal(summary.total_net_worth, 0);
});

test('PR6A i18n: chaves novas PT-PT/EN presentes nos dois', async () => {
  const pt = (await import('../../frontend/src/i18n/pt.js')).default;
  const en = (await import('../../frontend/src/i18n/en.js')).default;
  for (const key of ['Primeiros passos', 'Importa o primeiro extrato',
    'Ligar transferências', 'Organizar os 10 maiores grupos',
    'Passo {0} de {1}', 'Ignorar por agora', 'Remover linha {0}',
    'Modo de ligação', 'Vista temporal', 'Modo de cálculo']) {
    assert.ok(key in pt, `pt: ${key}`);
    assert.ok(key in en, `en: ${key}`);
    assert.notEqual(en[key], key, `en traduzido: ${key}`);
  }
});
