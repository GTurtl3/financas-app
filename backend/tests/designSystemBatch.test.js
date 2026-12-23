// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const exists = (p) => fs.existsSync(new URL('../../' + p, import.meta.url));

// Main Logic
test('useBatchSelection: template de lote reutilizável', async () => {
  // CI corre testes backend antes de instalar o frontend: shim de Vue.
  const source = read('frontend/src/composables/useBatchSelection.js')
    .replace("import { computed, ref, unref } from 'vue';",
      'const ref = (value) => ({ value });'
      + 'const computed = (fn) => ({ get value() { return fn(); } });'
      + 'const unref = (value) => value?.value ?? value;');
  const { useBatchSelection } = await import(`data:text/javascript,${encodeURIComponent(source)}`);
  const items = [{ id: 1, c: 0.8 }, { id: 2, c: 0.9 }, { id: 3, c: 0.98 }];
  const sel = useBatchSelection(() => items, (item) => item.id);
  sel.selectWhere((item) => item.c >= 0.9);
  assert.deepEqual([...sel.selected.value], [2, 3]);
  assert.equal(sel.selectedCount.value, 2);
  assert.deepEqual(sel.selectedItems.value.map((i) => i.id), [2, 3]);
  sel.toggle(items[0], true);
  assert.equal(sel.selectedCount.value, 3);
  sel.selectNone();
  assert.equal(sel.selectedCount.value, 0);
  sel.selectAll();
  assert.equal(sel.selectedCount.value, 3);
  sel.clear();
  assert.equal(sel.selectedCount.value, 0);
});

test('biblioteca UI: componentes e tokens do design system', () => {
  for (const name of ['UiButton', 'UiInput', 'UiSelect', 'UiModal', 'UiCard', 'UiBadge',
    'UiAlert', 'UiEmptyState', 'UiLoadingState', 'UiErrorState',
    'UiBatchToolbar', 'UiBatchList', 'UiDataTable']) {
    assert.ok(exists(`frontend/src/components/ui/${name}.vue`), name);
  }
  const index = read('frontend/src/components/ui/index.js');
  for (const name of ['UiButton', 'UiModal', 'UiBatchToolbar', 'UiBatchList', 'UiDataTable']) {
    assert.match(index, new RegExp(name));
  }
  const css = read('frontend/src/style.css');
  for (const token of ['--space-', '--font-size-', '--radius-', '--shadow-',
    '.btn-ghost', '.badge-positive', '.alert-error', '.data-table', '.skeleton']) {
    assert.ok(css.includes(token), token);
  }
  assert.ok(exists('docs/design-system.md'));
  assert.ok(exists('docs/design-system.pt.md'));
});

test('template aplicado: duplicados e backlog por entidade em lote', () => {
  const dup = read('frontend/src/components/maintenance/OrganizationSuggestions.vue');
  assert.match(dup, /UiBatchToolbar/);
  assert.match(dup, /useBatchSelection/);
  const backlog = read('frontend/src/components/transactions/UncategorizedGroupsModal.vue');
  assert.match(backlog, /UiBatchToolbar/);
  // PR6A: lógica do backlog extraída para useUncategorizedGroups.
  const backlogLogic = read('frontend/src/composables/useUncategorizedGroups.js');
  assert.match(backlogLogic, /useBatchSelection/);
  assert.match(backlog, /applySelectedGroups/);
  assert.match(backlog, /createCategoryAndApply/);
});
