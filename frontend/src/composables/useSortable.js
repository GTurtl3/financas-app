// Ordenação clicável reutilizável para tabelas (cliente) e estado de
// ordenação server-side (Movimentos). A escolha persiste em localStorage
// por tabela (`key`), só neste navegador/dispositivo.
import { computed, ref, unref } from 'vue';

const STORAGE_PREFIX = 'financas-sort-v1:';
const DIRECTIONS = ['asc', 'desc'];

// --- Helpers ---
function normalizeColumns(columns) {
  const normalized = {};
  if (Array.isArray(columns)) {
    for (const column of columns) normalized[column] = {};
    return normalized;
  }
  for (const [column, definition] of Object.entries(columns || {})) {
    if (typeof definition === 'function' || typeof definition === 'string') {
      normalized[column] = { get: definition };
    } else {
      normalized[column] = definition || {};
    }
  }
  return normalized;
}

function valueOf(row, column, definition) {
  if (typeof definition.get === 'function') return definition.get(row);
  if (typeof definition.get === 'string') return row?.[definition.get];
  return row?.[column];
}

function isEmpty(value) {
  return value === null || value === undefined || value === '';
}

function compareValues(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  // Datas ISO (YYYY-MM-DD) e períodos (YYYY-MM) ordenam bem como texto;
  // localeCompare com numeric trata também nomes com números.
  return String(a).localeCompare(String(b), undefined, { sensitivity: 'base', numeric: true });
}

function readPersisted(storageKey, columns) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (saved && columns[saved.key] && DIRECTIONS.includes(saved.dir)) return saved;
  } catch { /* localStorage indisponível ou valor inválido: usa o default */ }
  return null;
}

// --- Public API ---
// columns: { nome: 'campo' | (row) => valor | { get, defaultDir } } ou ['a', 'b']
// rows: array, ref/computed ou função que devolve o array (opcional;
//       sem rows, usa sortRows(lista) ou só o estado para ordenação no servidor)
// onChange({ key, dir }): chamado após toggleSort (ex.: recarregar do servidor)
export function useSortable({ key, rows, columns, defaultSort, onChange } = {}) {
  const columnDefs = normalizeColumns(columns);
  const columnKeys = Object.keys(columnDefs);
  const fallbackKey = defaultSort?.key && columnDefs[defaultSort.key]
    ? defaultSort.key
    : columnKeys[0];
  const fallbackDir = DIRECTIONS.includes(defaultSort?.dir) ? defaultSort.dir : 'asc';
  const storageKey = key ? `${STORAGE_PREFIX}${key}` : null;
  const persisted = storageKey ? readPersisted(storageKey, columnDefs) : null;

  const sortKey = ref(persisted?.key || fallbackKey || '');
  const sortDir = ref(persisted?.dir || fallbackDir);

  function persist() {
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ key: sortKey.value, dir: sortDir.value }));
    } catch { /* persistência é opcional */ }
  }

  function setSort(column, dir) {
    if (!columnDefs[column] || !DIRECTIONS.includes(dir)) return;
    sortKey.value = column;
    sortDir.value = dir;
    persist();
  }

  function toggleSort(column) {
    if (!columnDefs[column]) return;
    if (sortKey.value === column) {
      sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc';
    } else {
      sortKey.value = column;
      const preferred = columnDefs[column].defaultDir;
      sortDir.value = DIRECTIONS.includes(preferred) ? preferred : 'asc';
    }
    persist();
    onChange?.({ key: sortKey.value, dir: sortDir.value });
  }

  function ariaSort(column) {
    if (sortKey.value !== column) return undefined;
    return sortDir.value === 'asc' ? 'ascending' : 'descending';
  }

  // Cópia ordenada (estável; vazios sempre no fim, nos dois sentidos).
  // Não muta a lista original nem os objetos (v-model/seleções intactos).
  function sortRows(list) {
    const items = Array.isArray(list) ? list : [];
    const definition = columnDefs[sortKey.value];
    if (!definition) return [...items];
    const factor = sortDir.value === 'asc' ? 1 : -1;
    return items
      .map((row, index) => ({ row, index, value: valueOf(row, sortKey.value, definition) }))
      .sort((a, b) => {
        if (isEmpty(a.value) && isEmpty(b.value)) return a.index - b.index;
        if (isEmpty(a.value)) return 1;
        if (isEmpty(b.value)) return -1;
        return compareValues(a.value, b.value) * factor || a.index - b.index;
      })
      .map((entry) => entry.row);
  }

  const sortedRows = computed(() => {
    const source = typeof rows === 'function' ? rows() : unref(rows);
    return sortRows(source);
  });

  return { sortKey, sortDir, toggleSort, setSort, ariaSort, sortRows, sortedRows };
}
