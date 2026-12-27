// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPreviewStale } from '../../frontend/src/utils/importPreview.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf-8');

// O composable importa `ref` do Vue, mas o CI corre os testes do backend
// antes de instalar o frontend (e no Windows nem o instala). A lógica só
// usa `.value`, por isso o teste carrega a fonte real com um shim de `ref`
// em vez de depender de frontend/node_modules existir.
const composableSource = read('frontend/src/composables/useModalSubmission.js')
  .replace("import { ref } from 'vue';", 'const ref = (value) => ({ value });');
const { useModalSubmission } = await import(
  `data:text/javascript;base64,${Buffer.from(composableSource).toString('base64')}`
);

// --- Helper Methods ---
function contrastRatio([r1, g1, b1], [r2, g2, b2]) {
  const luminance = (r, g, b) => {
    const channel = (value) => {
      const s = value / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  const [hi, lo] = [luminance(r1, g1, b1), luminance(r2, g2, b2)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

function tokenValues(css, name) {
  return [...css.matchAll(new RegExp(`--rgb-${name}:\\s*(\\d+)\\s+(\\d+)\\s+(\\d+);`, 'g'))]
    .map((match) => [Number(match[1]), Number(match[2]), Number(match[3])]);
}

// --- Tests ---
test('modal: duplo-submit ignorado enquanto busy, erro capturado no modal', async () => {
  const { busy, error, run, reset } = useModalSubmission();
  let calls = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const first = run(async () => { calls += 1; await gate; });
  assert.equal(busy.value, true);
  // Segunda submissão (duplo clique/Enter) não repete o pedido.
  assert.equal(await run(async () => { calls += 1; }), false);
  release();
  assert.equal(await first, true);
  assert.equal(calls, 1);
  assert.equal(busy.value, false);
  assert.equal(error.value, '');

  // Falha da API fica no estado do modal (não na página) e permite retry.
  assert.equal(await run(async () => { throw new Error('Saldo insuficiente.'); }), false);
  assert.equal(error.value, 'Saldo insuficiente.');
  assert.equal(busy.value, false);
  reset();
  assert.equal(error.value, '');
  assert.equal(await run(async () => {}), true);
});

test('import: preview fica stale ao mudar conta, perfil, conta detetada ou mapeamento', () => {
  const snapshot = {
    accountId: 3,
    profileId: '',
    createDetected: false,
    mapping: { date: 0, description: 1, amount: 2 }
  };
  const same = { accountId: '3', profileId: '', createDetected: false, mapping: { date: 0, description: 1, amount: 2, invertSign: false } };
  assert.equal(isPreviewStale(null, same), false);
  assert.equal(isPreviewStale(snapshot, same), false);
  assert.equal(isPreviewStale(snapshot, { ...same, accountId: 4 }), true);
  assert.equal(isPreviewStale(snapshot, { ...same, profileId: 7 }), true);
  assert.equal(isPreviewStale(snapshot, { ...same, createDetected: true }), true);
  assert.equal(isPreviewStale(snapshot, { ...same, mapping: { ...same.mapping, amount: 3 } }), true);
  assert.equal(isPreviewStale(snapshot, { ...same, mapping: { ...same.mapping, invertSign: true } }), true);
  assert.equal(isPreviewStale(snapshot, { ...same, mapping: { date: 0, description: 1 } }), true);
});

test('import: cartão bloqueia importar com preview stale', () => {
  const card = read('frontend/src/components/imports/StatementUploadCard.vue')
    + read('frontend/src/composables/useStatementUpload.js');
  assert.match(card, /isPreviewStale\(previewSnapshot\.value/);
  assert.match(card, /!previewStale\.value/);
  assert.match(card, /previewSnapshot\.value = \{ \.\.\.usedInputs/);
  assert.match(card, /previewSnapshot\.value = usedInputs;/);
});

test('modais emit-save: busy, guarda de duplo-submit e erro dentro do modal', () => {
  const modals = [
    'frontend/src/components/people/AvulsaDebtModal.vue',
    'frontend/src/components/people/PersonFormModal.vue',
    'frontend/src/components/people/SettlementFormModal.vue',
    'frontend/src/components/transactions/InternalTransferModal.vue',
    'frontend/src/components/transactions/LinkTransactionsModal.vue',
    'frontend/src/components/transactions/SplitTransactionModal.vue',
    'frontend/src/components/transactions/TransactionFormModal.vue'
  ];
  for (const modal of modals) {
    const src = read(modal);
    assert.match(src, /busy: \{ type: Boolean/, modal);
    assert.match(src, /submitError: \{ type: String/, modal);
    assert.match(src, /if \(props\.busy\) return;/, modal);
    assert.match(src, /errorMessage \|\| submitError/, modal);
    // Fechar bloqueado em busy: guarda local ou UiModal :busy (PR6A/PR6B).
    assert.ok(/if \(!props\.busy\) emit\('close'\)/.test(src)
      || /<UiModal[^>]*:busy="busy"/.test(src), modal);
  }
  for (const view of ['frontend/src/views/PeopleDebtsView.vue', 'frontend/src/views/TransactionsView.vue']) {
    const src = read(view);
    // ADR 006: modais de movimentos extraídos para useTransactionModals.
    const submissionSrc = view.includes('TransactionsView')
      ? read('frontend/src/composables/useTransactionModals.js') : src;
    assert.match(submissionSrc, /useModalSubmission\(\)/, view);
    assert.match(src, /:submit-error=/, view);
    assert.match(src, /:busy=/, view);
  }
});

test('contraste: botões destrutivos usam bg-negative-solid (AA nos dois temas)', () => {
  const css = read('frontend/src/style.css');
  // --rgb-negative é texto sobre fundo claro/escuro; como fundo com texto
  // branco falha no tema escuro (2.69:1). O token solid passa nos dois.
  for (const rgb of tokenValues(css, 'negative-solid')) {
    assert.ok(contrastRatio([255, 255, 255], rgb) >= 4.5, `negative-solid ${rgb}`);
  }
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return /\.(vue|js|css)$/.test(entry.name) ? [full] : [];
  });
  for (const file of walk(path.join(root, 'frontend/src'))) {
    const src = fs.readFileSync(file, 'utf-8');
    assert.doesNotMatch(src, /bg-negative(?![-\w])/, path.relative(root, file));
    assert.doesNotMatch(src, /bg-info text-white/, path.relative(root, file));
  }
});
