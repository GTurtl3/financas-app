// Categorização PR2: grafo, séries anónimas DD e real vs. bruto.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyKind, clusterAnonymousDirectDebits, detectLinkCandidates, economicBreakdown
} from '../src/services/correspondenceGraphService.js';

const tx = (id, date, amount, description, extra = {}) => ({
  id, date, amount, description, account_id: 1, type: amount < 0 ? 'EXPENSE' : 'INCOME',
  category_id: null, ...extra
});

test('classifyKind: 9 classes determinísticas sem adivinhar opacos', () => {
  assert.equal(classifyKind(tx(1, '2026-01-01', -500, 'COMPRA REVOLUT')).kind, 'OWN_INTERNAL_TRANSFER');
  assert.equal(classifyKind(tx(2, '2026-01-01', -120, 'IMPOSTO DE SELO')).kind, 'BANK_FEE_INTEREST');
  assert.equal(classifyKind(tx(3, '2026-01-01', -10000, 'LEVANTAMENTO NUMERARIO')).kind, 'ATM_WITHDRAWAL');
  assert.equal(classifyKind(tx(4, '2026-01-01', 150000, 'VENCIMENTO EMPRESA')).kind, 'SALARY_INCOME');
  assert.equal(classifyKind(tx(5, '2026-01-01', -3000, 'COMPRA CONTINENTE')).kind, 'MERCHANT_EXPENSE');
  assert.equal(classifyKind(tx(6, '2026-01-01', -3000, 'TRF MBWAY')).kind, null);
});

test('candidatos: interno/topup, pass-through e reembolso sem reutilizar movimentos', () => {
  const rows = [
    tx(1, '2026-01-01', -5000, 'COMPRA REVOLUT'),
    tx(2, '2026-01-02', 5000, 'TRF REVOLUT', { account_id: 2 }),
    tx(3, '2026-01-03', -2000, 'TRF MBWAY JOAO SILVA'),
    tx(4, '2026-01-05', 2000, 'TRF MBWAY JOAO SILVA'),
    tx(5, '2026-01-06', -9999, 'COMPRA CONTINENTE')
  ];
  const links = detectLinkCandidates(rows);
  assert.equal(links.length, 2);
  assert.equal(links[0].link_type, 'INTERNAL_TRANSFER');
  assert.ok(['PASSTHROUGH', 'REIMBURSEMENT'].includes(links[1].link_type));
});

test('48 débitos anónimos mensais agrupam numa série', () => {
  const rows = [];
  for (let i = 0; i < 48; i += 1) {
    const d = new Date(Date.UTC(2022, i, 15));
    rows.push(tx(i + 1, d.toISOString().slice(0, 10), -3999, 'DÉBITO DIRETO'));
  }
  rows.push(tx(99, '2026-01-15', -12345, 'COB REC'));
  const series = clusterAnonymousDirectDebits(rows);
  assert.equal(series.length, 1);
  assert.equal(series[0].count, 48);
  assert.equal(series[0].median_cents, 3999);
  assert.equal(series[0].total_cents, 48 * 3999);
});

test('real vs bruto fecha ao cêntimo sem dupla dedução REFUND/dívida', () => {
  const rows = [
    tx(1, '2026-01-01', 27612167, 'TRF ENTRADA'),
    tx(2, '2026-01-02', -27528958, 'TRF SAIDA'),
    tx(3, '2026-01-03', 10000, 'REEMBOLSO LOJA', { type: 'REFUND' }),
    tx(4, '2026-01-04', -10000, 'COMPRA LOJA', { category_id: 7 })
  ];
  const links = [
    { link_type: 'PASSTHROUGH', source_tx_id: 2, target_tx_id: 1, allocated_cents: 20000000, status: 'CONFIRMED' },
    { link_type: 'REIMBURSEMENT', source_tx_id: 4, target_tx_id: 3, allocated_cents: 10000, status: 'CONFIRMED' },
    { link_type: 'PASSTHROUGH', source_tx_id: 2, target_tx_id: 1, allocated_cents: 99999999, status: 'REJECTED' }
  ];
  const b = economicBreakdown(rows, links);
  assert.equal(b.gross_income_cents, 27612167 + 10000);
  assert.equal(b.real_income_cents, 27612167 - 20000000 + 10000); // REFUND não deduz
  assert.equal(b.real_expense_cents, 27528958 - 20000000); // compra deduzida pelo link
  assert.equal(b.net_cents, b.real_income_cents - b.real_expense_cents);
  assert.ok(b.real_expense_cents >= 0 && b.real_income_cents >= 0);
});

test('volume 5435: grafo+séries+breakdown rápidos e reconciliados', () => {
  const rows = [];
  for (let i = 0; i < 5435; i += 1) {
    const amount = i % 3 === 0 ? 1000 + i : -(500 + (i % 997));
    rows.push(tx(i + 1, `202${i % 7}-0${(i % 9) + 1}-15`, amount,
      i % 5 === 0 ? 'DÉBITO DIRETO' : 'COMPRA CONTINENTE'));
  }
  const start = Date.now();
  const links = detectLinkCandidates(rows);
  clusterAnonymousDirectDebits(rows);
  const b = economicBreakdown(rows, links);
  assert.ok(Date.now() - start < 2000);
  assert.equal(b.gross_income_cents - b.real_income_cents >= 0, true);
  assert.equal(rows.reduce((n, t) => n + t.amount, 0),
    b.gross_income_cents - b.gross_expense_cents);
});

test('capital/cheque gigante não distorce despesas operacionais nem progresso', () => {
  const rows = [
    tx(1, '2026-01-01', -18000000, 'EMI CHQ BANC'),
    tx(2, '2026-01-02', -17142472, 'FORMALIZACAO CAPITAL'),
    tx(3, '2026-01-03', -10000, 'COMPRA CONTINENTE', { category_id: 7 }),
    tx(4, '2026-01-04', -10000, 'COMPRA LOJA')
  ];
  const b = economicBreakdown(rows, []);
  assert.equal(b.categorized_expense_pct, 50);
  assert.ok(b.categorized_expense_gross_pct < 1);
  assert.equal(b.capital_unconfirmed_cents, 35142472);
  assert.equal(b.unconfirmed_cents, 10000);
  assert.equal(b.categorized_movements_pct, 25);
  assert.equal(b.movements_to_80_pct, 3);
});
