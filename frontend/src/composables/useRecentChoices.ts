// Memória local de escolhas frequentes (só neste navegador/dispositivo).
interface RecentChoice { id: string; count: number; at: number }
type RecentChoices = Record<string, RecentChoice[]>;

const KEY = 'financas-recent-choices-v1';

function readAll(): RecentChoices {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}

export function rememberChoice(kind: string, value: string | number | null | undefined): void {
  if (value === '' || value === null || value === undefined) return;
  const all = readAll();
  const list = Array.isArray(all[kind]) ? all[kind] : [];
  const id = String(value);
  const existing = list.find((item) => item.id === id);
  if (existing) { existing.count += 1; existing.at = Date.now(); }
  else list.push({ id, count: 1, at: Date.now() });
  all[kind] = list.sort((a, b) => b.count - a.count || b.at - a.at).slice(0, 8);
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* memória é opcional */ }
}

export function recentChoiceIds(kind: string): string[] {
  const list = readAll()[kind];
  return Array.isArray(list) ? list.map((item) => item.id) : [];
}

export function lastChoiceId(kind: string): string {
  const list = readAll()[kind];
  if (!Array.isArray(list) || !list.length) return '';
  return [...list].sort((a, b) => b.at - a.at)[0].id;
}
