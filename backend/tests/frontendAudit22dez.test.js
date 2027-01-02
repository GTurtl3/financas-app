// Auditoria frontend 22dez: parser monetário PT/EN, sequenciamento de
// pedidos, busy por ação e regressões estáticas dos achados P1/P2.
// O CI corre os testes do backend sem frontend/node_modules: os módulos
// que importam Vue/i18n são carregados da fonte real com shims mínimos.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequestSequencer } from '../../frontend/src/utils/requestSequence.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf-8');
const loadWithShims = async (relative, replacements) => {
  let source = read(relative);
  for (const [from, to] of replacements) {
    assert.ok(source.includes(from), `${relative}: shim não aplicado: ${from}`);
    source = source.replace(from, to);
  }
  return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
};

const formatters = await loadWithShims('frontend/src/utils/formatters.js', [
  [
    "import { intlLocale, t } from '../i18n/index.js';",
    "const intlLocale = { value: 'pt-PT' }; const t = (key) => key;"
  ],
  [
    "import { localYearMonth } from './localDate.js';",
    "const localYearMonth = () => '2026-12';"
  ],
  [
    "import { isPrivacyMasked, PRIVACY_MASK } from '../composables/usePrivacyMode.ts';",
    "const isPrivacyMasked = () => false; const PRIVACY_MASK = '••••';"
  ],
  [
    "export { maskSensitiveText } from '../composables/usePrivacyMode.ts';",
    "export const maskSensitiveText = (value) => (value == null ? '' : String(value));"
  ]
]);

const { useActionBusy } = await loadWithShims(
  'frontend/src/composables/useActionBusy.js',
  [["import { ref } from 'vue';", 'const ref = (value) => ({ value });']]
);

// --- P1-1: parser monetário locale-aware ---
test('parser: formatos PT-PT e EN dão os cêntimos certos', () => {
  const { parseEurosToCents } = formatters;
  assert.equal(parseEurosToCents('1.234,56'), 123456);
  assert.equal(parseEurosToCents('1 234,56'), 123456);
  assert.equal(parseEurosToCents('1.234'), 123400); // milhares PT, não 1,23 €
  assert.equal(parseEurosToCents('1,234.56'), 123456);
  assert.equal(parseEurosToCents('12,34'), 1234);
  assert.equal(parseEurosToCents('12.34'), 1234);
  assert.equal(parseEurosToCents('-1.234,56'), -123456);
  assert.equal(parseEurosToCents('0,005'), 1); // arredonda >2 casas
  assert.equal(parseEurosToCents(12.34), 1234);
});

test('parser: científico/hex/agrupamentos inválidos são rejeitados', () => {
  const { parseEurosToCents, parseLocaleDecimal } = formatters;
  for (const bad of ['1e3', '0x10', '12.34.56', '1,23,45', 'abc', '', 'Infinity', '1.23,45']) {
    assert.equal(parseEurosToCents(bad), null, bad);
  }
  assert.equal(parseEurosToCents(Number.POSITIVE_INFINITY), null);
  assert.equal(parseLocaleDecimal('3,5'), 3.5);
  assert.equal(parseLocaleDecimal('1e3'), null);
});

test('centsToEuroInput: vírgula em PT-PT, ponto em EN', async () => {
  // Mesmo módulo com locale EN para confirmar o formato do input.
  const en = await loadWithShims('frontend/src/utils/formatters.js', [
    [
      "import { intlLocale, t } from '../i18n/index.js';",
      "const intlLocale = { value: 'en-US' }; const t = (key) => key;"
    ],
    [
      "import { localYearMonth } from './localDate.js';",
      "const localYearMonth = () => '2026-12';"
    ],
    [
      "import { isPrivacyMasked, PRIVACY_MASK } from '../composables/usePrivacyMode.ts';",
      "const isPrivacyMasked = () => false; const PRIVACY_MASK = '••••';"
    ],
    [
      "export { maskSensitiveText } from '../composables/usePrivacyMode.ts';",
      "export const maskSensitiveText = (value) => (value == null ? '' : String(value));"
    ]
  ]);
  assert.match(formatters.centsToEuroInput(123456), /,56$/);
  assert.equal(en.centsToEuroInput(123456), '1,234.56');
  // Ida e volta: o que o input mostra volta a parsear para o mesmo valor.
  assert.equal(formatters.parseEurosToCents(formatters.centsToEuroInput(123456)), 123456);
  assert.equal(en.parseEurosToCents(en.centsToEuroInput(123456)), 123456);
});

// --- P2-6: sequenciamento ---
test('requestSequence: só o token mais recente escreve', () => {
  const sequencer = createRequestSequencer();
  const first = sequencer.next();
  const second = sequencer.next();
  assert.equal(sequencer.isCurrent(first), false);
  assert.equal(sequencer.isCurrent(second), true);
  sequencer.invalidate();
  assert.equal(sequencer.isCurrent(second), false);
});

// --- P1-4: busy por ação ---
test('useActionBusy: mesma ação não corre em paralelo, outras sim', async () => {
  const { isBusy, run } = useActionBusy();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let calls = 0;
  const first = run('pay:3', async () => { calls += 1; await gate; });
  assert.equal(isBusy('pay:3'), true);
  assert.equal(await run('pay:3', async () => { calls += 1; }), false);
  assert.equal(await run('pay:4', async () => { calls += 1; }), true);
  release();
  assert.equal(await first, true);
  assert.equal(calls, 2);
  assert.equal(isBusy('pay:3'), false);
});

// --- Regressões estáticas dos achados ---
test('P1-2: drilldown de Stats usa totais do overview (mês), não do ano', () => {
  const stats = read('frontend/src/views/StatsView.vue');
  assert.match(stats, /activeTotals[\s\S]{0,400}overviewData\.value\?\.totals/);
});

test('P1-4: POST de criação levam idempotencyKey nos serviços', () => {
  const services = [
    'accountService', 'automationService', 'budgetService', 'categoryService',
    'debtService', 'goalService', 'importService', 'investmentService',
    'loanService', 'netWorthService', 'personService', 'planningService',
    'ruleService', 'tagService', 'transactionService'
  ];
  for (const name of services) {
    const source = read(`frontend/src/services/${name}.js`);
    assert.ok(source.includes('idempotencyKey: true'), `${name} sem idempotencyKey`);
  }
});

test('P1-4: payNext confirma e tem busy (não duplica prestação)', () => {
  const loans = read('frontend/src/views/LoansView.vue');
  // UiConfirmModal (confirmDialog) substitui window.confirm: a confirmação
  // aguardada tem de preceder o registo da prestação dentro de payNext.
  const payNext = loans.slice(loans.indexOf('async function payNext'),
    loans.indexOf('async function remove'));
  const confirmAt = payNext.indexOf('await confirmDialog(');
  assert.ok(confirmAt >= 0 && confirmAt < payNext.indexOf('loanService.addPayment('));
  assert.match(loans, /isBusy\(`pay:/);
});

test('P2-8: BulkBar só limpa a escolha após sucesso e ignora atalhos com modal', () => {
  const bar = read('frontend/src/components/transactions/TransactionBulkBar.vue');
  assert.ok(!/emit\('bulk-[^)]*\);\s*\n\s*\w+\.value = ''/.test(bar), 'limpa antes do sucesso');
  assert.match(bar, /document\.querySelector\('\[aria-modal="true"\]'\)/);
});

test('P2-11: regra ≥44px fora de @layer vence utilities min-h-10', () => {
  const css = read('frontend/src/style.css');
  assert.ok(
    css.lastIndexOf('min-height: 2.75rem') > css.indexOf('@layer components'),
    'regra 44px tem de ser unlayered (depois das @layer)'
  );
  // E nenhuma utility abaixo de 44px resta nos templates.
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
  for (const file of walk(path.join(root, 'frontend/src'))) {
    if (!file.endsWith('.vue')) continue;
    const source = fs.readFileSync(file, 'utf-8');
    assert.ok(!/min-[hw]-(8|9|10)\b|min-[hw]-\[(32|36|40|42)px\]/.test(source), file);
  }
});

test('P2-9/P2-10: sem catch vazios nem PT hardcoded conhecidos', () => {
  const checks = [
    ['frontend/src/views/StatsView.vue', /\.catch\(\(\) => \{\}\)/],
    ['frontend/src/components/stats/MonthlyEvolutionBarChart.vue', /label: '(Receitas|Despesas)'/],
    ['frontend/src/components/people/SuggestedMatchesCard.vue', /match_reasons\.join/],
    ['frontend/src/components/maintenance/SystemBackupPanel.vue', /\(encriptado\)|\(em claro\)/],
    ['frontend/src/views/ReportsView.vue', /\{\{ row\.type \}\}/]
  ];
  for (const [file, pattern] of checks) {
    assert.ok(!pattern.test(read(file)), `${file}: ${pattern}`);
  }
});

test('P3: componentes mortos removidos', () => {
  for (const file of [
    'frontend/src/components/dashboard/AccountBalanceCard.vue',
    'frontend/src/components/dashboard/RecentTransactionsList.vue',
    'frontend/src/components/stats/TopRankingsPanel.vue',
    'frontend/src/composables/useEscapeClose.js'
  ]) {
    assert.equal(fs.existsSync(path.join(root, file)), false, file);
  }
});
