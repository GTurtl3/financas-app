// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { localDateISO, localYearMonth } from '../../frontend/src/utils/localDate.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf-8');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

// --- Tests ---
test('hoje: data local, nunca UTC (perto da meia-noite não muda de dia)', () => {
  // Construído em hora local: em qualquer fuso tem de dar o mesmo dia.
  assert.equal(localDateISO(new Date(2026, 0, 1, 0, 30)), '2026-01-01');
  assert.equal(localDateISO(new Date(2026, 11, 31, 23, 30)), '2026-12-31');
  assert.equal(localYearMonth(new Date(2026, 0, 1, 0, 30)), '2026-01');
  // Nenhum "hoje" via toISOString no frontend.
  const offenders = walk(path.join(root, 'frontend/src'))
    .filter((f) => /\.(vue|js)$/.test(f) && !f.endsWith('localDate.js'))
    .filter((f) => fs.readFileSync(f, 'utf-8').includes('toISOString()'));
  assert.deepEqual(offenders, []);
});

test('i18n lazy: só o dicionário ativo é importado (dinâmico)', () => {
  const index = read('frontend/src/i18n/index.js');
  assert.ok(!/import\s+(pt|en)\s+from/.test(index), 'sem import estático de dicionários');
  assert.ok(index.includes("pt: async () => ({ default: {} })") && index.includes("import('./en.js')"));
  assert.ok(read('frontend/src/main.js').includes('initI18n().finally'));
});

test('editar objetivo/crédito/bem: serviço PUT + formulário de edição', () => {
  assert.ok(read('frontend/src/services/goalService.js').includes('apiClient.put(`/goals/${id}`'));
  assert.ok(read('frontend/src/services/loanService.js').includes('apiClient.put(`/loans/${id}`'));
  assert.ok(read('frontend/src/services/netWorthService.js').includes('apiClient.put(`/net-worth/items/${id}`'));
  assert.ok(read('frontend/src/views/GoalsView.vue').includes('goalService.update(editingGoalId.value'));
  assert.ok(read('frontend/src/views/LoansView.vue').includes('loanService.update(editingLoanId.value'));
  assert.ok(read('frontend/src/views/NetWorthView.vue').includes('netWorthService.updateItem(editingItemId.value'));
});

test('listas acionáveis: insights, forecast, orçamentos, contribuições', () => {
  // PR6A: insights extraídos para StatsInsights (mesmas asserções).
  const stats = read('frontend/src/components/stats/StatsInsights.vue');
  assert.ok(stats.includes("query: { tab: 'RECURRING' }"), 'insight subida → recorrente');
  assert.ok(stats.includes('query: { search: item.category }'), 'insight anomalia → movimentos');
  assert.ok(stats.includes('to="/pessoas"'), 'insight pessoa → perfil');
  const planning = read('frontend/src/views/PlanningView.vue');
  assert.ok(planning.includes('markForecastBillPaid'), 'forecast: marcar fatura paga');
  assert.ok(planning.includes('editForecastRecurring'), 'forecast: editar recorrente');
  assert.ok(planning.includes('budgetTransactionsLink'), 'orçamento → movimentos do mês');
  assert.ok(read('frontend/src/views/GoalsView.vue').includes('goalService.deleteContribution'),
    'contribuição eliminável');
  // Links de insights/orçamentos têm destino real: filtros por query.
  const transactions = read('frontend/src/views/TransactionsView.vue');
  assert.ok(transactions.includes('parseTransactionsQuery(route.query)') && transactions.includes('transactionsQuery'));
});

test('auto-organizar/auto-ligar só com confirmação prévia', () => {
  // ADR 006: auto-organizar de movimentos extraído para useTransactionQuickActions.
  // UiConfirmModal (confirmDialog) substitui window.confirm: em cada ação a
  // confirmação aguardada tem de preceder a ação, dentro da própria função
  // (não basta o import nem uma confirmação de outra ação anterior).
  const quick = read('frontend/src/composables/useTransactionQuickActions.js');
  const autoOrganizeAll = quick.slice(quick.indexOf('async function handleAutoOrganizeAll'));
  assert.ok(autoOrganizeAll.indexOf('await confirmDialog(') >= 0
    && autoOrganizeAll.indexOf('await confirmDialog(') < autoOrganizeAll.indexOf('autoOrganize()'));
  // Ação única: confirmação antes de regras e do motor encadeados.
  const cleanup = read('frontend/src/components/maintenance/CleanupAutomationTab.vue');
  const handleAutoOrganize = cleanup.slice(cleanup.indexOf('async function handleAutoOrganize'),
    cleanup.indexOf('async function handleRulesOnly'));
  const confirmAt = handleAutoOrganize.indexOf('await confirmDialog(');
  assert.ok(confirmAt >= 0 && confirmAt < handleAutoOrganize.indexOf('await applyRules()'));
  assert.ok(confirmAt < handleAutoOrganize.indexOf('runCalibrated(false)'));
  // Auto-ligar: revisão em lote no modal, confirmação antes de ligar.
  const modal = read('frontend/src/components/transactions/InternalTransfersModal.vue');
  const linkSelected = modal.slice(modal.indexOf('async function linkSelected'));
  assert.ok(linkSelected.indexOf('await confirmDialog(') >= 0
    && linkSelected.indexOf('await confirmDialog(') < linkSelected.indexOf('autoLinkTransfers('));
});

test('números com âmbito/período e aria-labels contextuais', () => {
  assert.ok(read('frontend/src/views/DashboardView.vue').includes('selectedMonthLabel'));
  assert.ok(read('frontend/src/views/StatsView.vue').includes('totalsScope'));
  assert.ok(read('frontend/src/components/planning/PlanningForecastPanel.vue').includes("t('Âmbito: todas as contas ativas"));
  assert.ok(read('frontend/src/components/planning/PlanningBudgetsPanel.vue').includes("t('Âmbito: despesas de {0}"));
  assert.ok(read('frontend/src/views/NetWorthView.vue').includes("t('Valores de hoje ({0})"));
  assert.ok(read('frontend/src/views/GoalsView.vue').includes("t('Editar objetivo {0}'"));
  assert.ok(read('frontend/src/views/LoansView.vue').includes("t('Registar prestação de {0} ({1})'"));
  assert.ok(read('frontend/src/components/planning/PlanningForecastPanel.vue').includes("t('Marcar fatura {0} como paga'"));
});

test('sem PT hardcoded conhecido em modo EN', () => {
  const planning = read('frontend/src/views/PlanningView.vue');
  assert.ok(!planning.includes("CANCELLED: 'Cancelada'"));
  assert.ok(!planning.includes("showSuccess('Pagamento"));
  assert.ok(!read('frontend/src/views/NetWorthView.vue').includes("? 'bem' : 'passivo'"));
  assert.ok(read('frontend/src/components/people/PersonDebtsHistory.vue')
    .includes('t(statusLabel[debt.status])'));
  assert.ok(!read('frontend/src/views/TransactionsView.vue').includes('`Auto-organização concluída:'));
});

test('i18n: paridade PT/EN e sem chaves duplicadas', async () => {
  const keysOf = (file) => [...read(file).matchAll(/^\s+"((?:[^"\\]|\\.)*)":/gm)].map((m) => m[1]);
  for (const file of ['frontend/src/i18n/pt.js', 'frontend/src/i18n/en.js']) {
    const keys = keysOf(file);
    assert.equal(new Set(keys).size, keys.length, `${file} sem duplicados`);
  }
  const pt = (await import('../../frontend/src/i18n/pt.js')).default;
  const en = (await import('../../frontend/src/i18n/en.js')).default;
  assert.deepEqual(Object.keys(pt).sort(), Object.keys(en).sort());
});

test('backup fora de Organizar; vistas sem monólitos >800 linhas', () => {
  const router = read('frontend/src/router/index.js');
  assert.ok(router.includes("path: '/backup'") && router.includes("tab: 'BACKUP'"), 'redirect /backup');
  assert.ok(!read('frontend/src/views/OrganizeView.vue').includes('BACKUP'), 'Organizar sem backup');
  for (const file of ['frontend/src/views/PlanningView.vue',
    'frontend/src/views/TransactionsView.vue', 'frontend/src/views/MaintenanceView.vue']) {
    assert.ok(read(file).split('\n').length < 800, `${file} < 800 linhas`);
  }
});
