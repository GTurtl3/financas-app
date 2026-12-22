// Pesquisa + ordenação + paginação no cliente para listas (settings,
// planeamento, objetivos, posições, dívidas, perfis...). Puro estado +
// computed; a UI é o componente ListControls.
import { computed, ref, unref, watch } from 'vue';

function normalizeText(value) {
  return String(value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function compareValues(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (a === null || a === undefined || a === '') return 1;
  if (b === null || b === undefined || b === '') return -1;
  return String(a).localeCompare(String(b), undefined, { sensitivity: 'base', numeric: true });
}

// rows: ref/computed/função -> array
// searchText(row) -> string pesquisável
// sortOptions: [{ value, label, get(row) }] (label já traduzido pelo pai)
export function useListControls(rows, { searchText, sortOptions = [], pageSize = 25, defaultSort } = {}) {
  const query = ref('');
  const sortValue = ref(defaultSort || sortOptions[0]?.value || '');
  const sortDir = ref('asc');
  const page = ref(1);

  const filtered = computed(() => {
    const source = typeof rows === 'function' ? rows() : unref(rows);
    const list = Array.isArray(source) ? source : [];
    const needle = normalizeText(query.value.trim());
    const searched = needle && searchText
      ? list.filter((row) => normalizeText(searchText(row)).includes(needle))
      : [...list];
    const option = sortOptions.find((item) => item.value === sortValue.value);
    if (!option?.get) return searched;
    const factor = sortDir.value === 'asc' ? 1 : -1;
    return searched
      .map((row, index) => ({ row, index }))
      .sort((a, b) => compareValues(option.get(a.row), option.get(b.row)) * factor || a.index - b.index)
      .map((entry) => entry.row);
  });

  const totalFiltered = computed(() => filtered.value.length);
  const totalPages = computed(() => Math.max(1, Math.ceil(totalFiltered.value / pageSize)));
  const visibleRows = computed(() => {
    const start = (Math.min(page.value, totalPages.value) - 1) * pageSize;
    return filtered.value.slice(start, start + pageSize);
  });

  // Mudar pesquisa/ordenação volta à primeira página; encolher a lista
  // nunca deixa uma página vazia (clamp).
  watch([query, sortValue, sortDir], () => { page.value = 1; });
  watch(totalPages, (pages) => { if (page.value > pages) page.value = pages; });

  function toggleSortDir() {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc';
  }

  return {
    query, sortValue, sortDir, page,
    filtered, visibleRows, totalFiltered, totalPages, toggleSortDir
  };
}
